// AI Fitness Coach: private conversations, saved in the database, answered from the member's own data.
import { HttpError, bad } from '../util.js';
import { COACH } from './prompts/index.js';
import { screenInput, guidanceFor, noteFor } from './safety.js';

const MAX_CONVERSATIONS = 50, MAX_MESSAGES = 300, HISTORY = 12, HISTORY_CHARS = 8000;
const title = (t) => String(t).replace(/\s+/g, ' ').trim().slice(0, 50) || 'New conversation';

export function makeCoach({ db, orch, ctx, usage }) {
  const q = (s, ...a) => db.prepare(s).get(...a), all = (s, ...a) => db.prepare(s).all(...a), run = (s, ...a) => db.prepare(s).run(...a);
  const msgOut = (m) => ({ id: m.id, role: m.role, content: m.content, meta: JSON.parse(m.meta || '{}'), createdAt: m.created_at });
  // Someone else's conversation looks exactly like one that does not exist.
  const owned = (uid, id) => { const c = q('SELECT * FROM ai_conversations WHERE id=? AND user_id=?', +id, uid); if (!c) throw new HttpError(404, 'Conversation not found.'); return c; };

  const list = (uid) => all('SELECT c.id,c.title,c.updated_at updatedAt,(SELECT COUNT(*) FROM ai_messages m WHERE m.conversation_id=c.id) messages FROM ai_conversations c WHERE c.user_id=? ORDER BY c.updated_at DESC,c.id DESC', uid);
  const get = (uid, id) => { const c = owned(uid, id); return { id: c.id, title: c.title, updatedAt: c.updated_at, messages: all('SELECT * FROM ai_messages WHERE conversation_id=? ORDER BY id', c.id).map(msgOut) }; };
  const remove = (uid, id) => { owned(uid, id); run('DELETE FROM ai_conversations WHERE id=?', +id); };
  const clearAll = (uid) => Number(run('DELETE FROM ai_conversations WHERE user_id=?', uid).changes);

  function history(convId) {
    const rows = all('SELECT role,content FROM ai_messages WHERE conversation_id=? ORDER BY id DESC LIMIT ?', convId, HISTORY).reverse(), out = [];
    for (const r of rows) { if (out.length && out[out.length - 1].role === r.role) out[out.length - 1].content += '\n' + r.content; else out.push({ role: r.role, content: r.content }); }
    while (out.length && out[0].role !== 'user') out.shift();
    let total = 0; const kept = []; for (let i = out.length - 1; i >= 0; i--) { total += out[i].content.length; if (total > HISTORY_CHARS && kept.length) break; kept.unshift(out[i]); }
    while (kept.length && kept[0].role !== 'user') kept.shift();
    return kept;
  }

  async function chat({ uid, conversationId, message, onDelta, signal }) {
    const text = String(message ?? '').replace(/\r\n/g, '\n').trim();
    if (!text) throw bad('Type a question first.');
    if (text.length > 2000) throw bad('Questions can be up to 2,000 characters.');
    const screen = screenInput(text); let conv = conversationId ? owned(uid, conversationId) : null, fresh = false;
    if (conv && q('SELECT COUNT(*) n FROM ai_messages WHERE conversation_id=?', conv.id).n >= MAX_MESSAGES) throw bad('This conversation is very long. Start a new one to keep answers sharp.');
    if (!conv) {
      if (q('SELECT COUNT(*) n FROM ai_conversations WHERE user_id=?', uid).n >= MAX_CONVERSATIONS) throw bad(`You can keep up to ${MAX_CONVERSATIONS} conversations. Delete an old one to start a new one.`);
      conv = q('SELECT * FROM ai_conversations WHERE id=?', Number(run('INSERT INTO ai_conversations(user_id,title) VALUES(?,?)', uid, title(text)).lastInsertRowid)); fresh = true;
    }
    const userMsgId = Number(run("INSERT INTO ai_messages(conversation_id,role,content,meta) VALUES(?,'user',?,?)", conv.id, text, JSON.stringify({ topics: screen.topics })).lastInsertRowid);
    const undo = () => { if (fresh) run('DELETE FROM ai_conversations WHERE id=?', conv.id); else run('DELETE FROM ai_messages WHERE id=?', userMsgId); };
    const save = (content, meta, extra = {}) => {
      const id = Number(run("INSERT INTO ai_messages(conversation_id,role,content,meta,prompt_version,model,tokens_in,tokens_out) VALUES(?,'assistant',?,?,?,?,?,?)", conv.id, content, JSON.stringify(meta), extra.promptVersion || null, extra.model || null, extra.tokens?.in ?? null, extra.tokens?.out ?? null).lastInsertRowid);
      run("UPDATE ai_conversations SET updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=?", conv.id);
      return msgOut(q('SELECT * FROM ai_messages WHERE id=?', id));
    };
    const convOut = () => ({ id: conv.id, title: conv.title });

    if (screen.level === 'block') { // emergencies never reach the model
      usage.blocked(uid, 'coach', screen.topics[0]); if (onDelta) onDelta(screen.reply);
      return { conversation: convOut(), message: save(screen.reply, { safety: 'redirect', topics: screen.topics }, { promptVersion: 'safety-v1' }) };
    }
    const c = ctx.forMember(uid), system = COACH.system(guidanceFor(screen.topics)) + '\n\n<member_data>\n' + JSON.stringify(c.data) + '\n</member_data>';
    const msgs = history(conv.id);
    try {
      const r = await orch.call({ uid, feature: 'coach', promptVersion: COACH.version, system, messages: msgs, hint: { feature: 'coach', used: c.used }, onDelta, signal });
      const note = noteFor(screen.topics);
      return { conversation: convOut(), message: save(r.text, { used: c.used, missing: c.missing, personalised: c.personalised, topics: screen.topics, ...(note ? { note } : {}) }, r), usage: usage.summary(uid) };
    } catch (e) { undo(); throw e; }
  }
  return { list, get, remove, clearAll, chat };
}
