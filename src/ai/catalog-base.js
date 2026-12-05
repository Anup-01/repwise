// Base ingredients for the Repwise food catalogue. Every value is per 100 g, a typical reference value rounded from published
// food-composition tables (IFCT 2017, USDA FoodData Central). They are NOT lab-measured, so every record built from them is labelled "estimated".
// Line format:  key|name|kcal|protein|carbs|fat|fibre|aliases[|diet]
// Groups give the default category, diet and "kind" (which cooking methods and dish templates the catalogue builds from them).
// Brand and packaged products are deliberately absent: their numbers come from a label or the Open Food Facts importer, never from here.
export const GROUPS = [
{ kind: 'leafy', cat: 'Leafy greens', diet: 'vegan', rows: `
amaranth_leaf|Amaranth leaves (chaulai)|23|2.5|4|0.3|2.2|chauli saag, lal saag, thotakura, harive soppu
mustard_green|Mustard greens (sarson)|27|2.9|4.7|0.4|3.2|sarson saag, sarson ka saag
kale|Kale|49|4.3|8.8|0.9|3.6|curly kale
romaine|Lettuce, romaine|17|1.2|3.3|0.3|2.1|cos lettuce
iceberg|Lettuce, iceberg|14|0.9|3|0.1|1.2|crisphead lettuce
rocket|Rocket (arugula)|25|2.6|3.7|0.7|1.6|arugula, eruca
chard|Swiss chard|19|1.8|3.7|0.2|1.6|silverbeet
bokchoy|Bok choy|13|1.5|2.2|0.2|1|pak choi, chinese cabbage
red_cabbage|Red cabbage|31|1.4|7.4|0.2|2.1|purple cabbage
colocasia_leaf|Colocasia leaves (arbi ke patte)|56|3.9|9.2|0.7|2.4|patra leaves, taro leaves, alu vadi leaves
radish_leaf|Radish leaves|28|3.8|3.5|0.5|1.5|mooli ke patte
beet_green|Beet greens|22|2.2|4.3|0.1|3.7|chukandar ke patte
drumstick_leaf|Drumstick leaves (moringa)|64|9.4|8.3|1.4|2|sahjan ke patte, murungai keerai
pumpkin_leaf|Pumpkin leaves|19|2.4|2.8|0.2|1|kaddu ke patte
watercress|Watercress|11|2.3|1.3|0.1|0.5|
collard|Collard greens|32|3|5.4|0.6|4|
dill|Dill leaves (suva)|43|3.5|7|1.1|2.1|sowa, shepu
parsley|Parsley|36|3|6.3|0.8|3.3|
basil|Basil, fresh|23|3.2|2.7|0.6|1.6|tulsi, thai basil
celery_leaf|Celery stalk|16|0.7|3|0.2|1.6|celery
spring_onion|Spring onion (greens and bulb)|32|1.8|7.3|0.2|2.6|green onion, scallion, hara pyaz
lemongrass|Lemongrass|99|1.8|25|0.5|0|
chicory|Chicory greens|23|1.7|4.7|0.3|4|
mint|Mint leaves|70|3.8|14.9|0.9|8|pudina
curry_leaf|Curry leaves|108|6.1|18.7|1|6.4|kadi patta, karuveppilai
`},
{ kind: 'veg', cat: 'Vegetables', diet: 'vegan', rows: `
zucchini|Zucchini|17|1.2|3.1|0.3|1|courgette, summer squash
broccoli_raw|Broccoli, raw (per 100 g)|34|2.8|6.6|0.4|2.6|hari gobi
brussels|Brussels sprouts|43|3.4|9|0.3|3.8|
kohlrabi|Kohlrabi (ganth gobi)|27|1.7|6.2|0.1|3.6|knol khol, navilkosu
turnip|Turnip (shalgam)|28|0.9|6.4|0.1|1.8|shalgam, shaljam
parsnip|Parsnip|75|1.2|18|0.3|4.9|
celery|Celery root|42|1.5|9.2|0.3|1.8|celeriac
leek|Leek|61|1.5|14|0.3|1.8|
fennel_bulb|Fennel bulb|31|1.2|7.3|0.2|3.1|saunf bulb
asparagus|Asparagus|20|2.2|3.9|0.1|2.1|
artichoke|Artichoke|47|3.3|10.5|0.2|5.4|
snake_gourd|Snake gourd (chichinda)|18|0.5|3.9|0.3|0.9|chichinga, padwal, pudalangai
ash_gourd|Ash gourd (petha)|13|0.4|3|0.1|2.9|winter melon, kushmanda, white pumpkin, safed kaddu
ivy_gourd|Ivy gourd (tindora)|18|1.2|3.1|0.1|1.6|tondli, kundru, kovakkai, dondakaya
cluster_bean|Cluster beans (gavar)|16|3.2|10.8|1.4|4.5|guar phali, gawar, kothavarangai
broad_bean|Broad beans (sem)|48|4.5|7|0.4|4.2|sem phali, avarekai, fava pods
raw_banana|Raw banana (kaccha kela)|89|1.2|22|0.3|2|plantain, vazhakkai, kanchkola
raw_papaya|Raw papaya|27|0.7|7|0.1|1.5|kachha papita
raw_jackfruit|Raw jackfruit|51|2.6|11|0.3|2.6|kathal raw, kadgi
raw_mango|Raw mango|60|0.5|14|0.3|1.8|kaccha aam, kairi
lotus_stem|Lotus stem (kamal kakdi)|74|2.6|17|0.1|4.9|nadru, bhein
banana_flower|Banana flower|51|1.7|9.9|0.6|5.7|kela phool, mocha, vazhaipoo
banana_stem|Banana stem|14|0.4|3.2|0.1|2|thanda, vazhaithandu, kelar thor
yam|Elephant foot yam (suran)|79|1.8|18.4|0.1|4.1|jimikand, senai kizhangu, ole
colocasia|Colocasia (arbi)|112|1.5|26.5|0.2|4.1|taro root, arvi, seppankizhangu, kochu
tapioca|Tapioca root (kappa)|160|1.4|38|0.3|1.8|cassava, kappa, mogo
shallot|Shallots (sambar onion)|72|2.5|17|0.1|3.2|chhota pyaz, small onion
red_onion|Onion, red|40|1.1|9.3|0.1|1.7|lal pyaz
white_onion|Onion, white|40|1.1|9.3|0.1|1.7|safed pyaz
red_pepper|Capsicum, red|31|1|6|0.3|2.1|red bell pepper, lal shimla mirch
yellow_pepper|Capsicum, yellow|27|1|6.3|0.2|0.9|yellow bell pepper
green_chilli|Green chilli|40|2|8.8|0.2|1.5|hari mirch, pachi mirchi
cherry_tomato|Cherry tomato|18|0.9|3.9|0.2|1.2|
oyster_mushroom|Mushroom, oyster|33|3.3|6.1|0.4|2.3|dhingri
shiitake|Mushroom, shiitake|34|2.2|6.8|0.5|2.5|
portobello|Mushroom, portobello|22|2.1|3.9|0.4|1.5|
baby_corn|Baby corn|26|2.3|4.6|0.4|1.9|
sweet_corn_cob|Sweet corn on the cob|86|3.3|19|1.4|2.7|bhutta, makka cob
green_peas_pod|Green peas in pod|81|5.4|14.5|0.4|5.7|matar phali
snow_peas|Snow peas|42|2.8|7.6|0.2|2.6|mangetout
sprouts_bean|Bean sprouts|30|3|6|0.2|1.8|moong sprouts raw, taogay
alfalfa|Alfalfa sprouts|23|4|2.1|0.7|1.9|
pointed_gourd|Pointed gourd (parwal)|20|2|2.2|0.3|3|parval, potol, kovakkai
sponge_gourd|Sponge gourd (nenua)|20|1.2|3.4|0.2|1.1|luffa, dhundul
tinda|Round gourd (tinda)|21|1.4|3.4|0.2|1.7|apple gourd, indian round gourd
kantola|Spine gourd (kantola)|17|3.1|4|0.3|3|kakrol, teasel gourd, akakara
cowpea_pod|Yardlong beans (long beans)|47|2.8|8.4|0.4|3|lobia pods, barbati, chawli phali
raw_turmeric|Raw turmeric (kachi haldi)|60|1.2|12.5|0.7|4|amba haldi
sunchoke|Jerusalem artichoke|73|2|17|0|1.6|
swede|Swede (rutabaga)|38|1.1|8.6|0.2|2.3|
butternut|Butternut squash|45|1|12|0.1|2|
acorn_squash|Acorn squash|40|0.8|10.4|0.1|1.5|
eggplant_round|Brinjal, round (bharta type)|25|1|5.9|0.2|3|
eggplant_long|Brinjal, long purple|25|1|5.9|0.2|3|
eggplant_baby|Brinjal, small (bagara baingan type)|25|1|5.9|0.2|3|
potato_baby|Potato, baby|77|2|17|0.1|2.2|chhota aloo, new potato
potato_red|Potato, red|70|1.9|15.9|0.1|1.7|
purple_yam|Purple yam (kand)|112|1.5|27|0.2|4|ratalu, kand, ube
water_chestnut|Water chestnut (singhara)|97|2.3|23.9|0.1|3|singhada, paniphal
bamboo_shoot|Bamboo shoots|27|2.6|5.2|0.3|2.2|bans ka kallu, soibum
horseradish|Horseradish|48|1.2|11.3|0.7|3.3|
radish_red|Radish, red|16|0.7|3.4|0.1|1.6|
radish_white|Radish, daikon|18|0.6|4.1|0.1|1.6|white radish
beet_golden|Beetroot, golden|43|1.6|9.6|0.2|2.8|
carrot_red|Carrot, red (gajar)|41|0.9|9.6|0.2|2.8|desi red gajar
cucumber_english|Cucumber, English|15|0.7|3.6|0.1|0.5|
pickling_cuke|Gherkin|15|0.7|3.6|0.1|0.5|
tomato_green|Tomato, green|23|1.2|5.1|0.2|1.1|
tomato_plum|Tomato, plum|18|0.9|3.9|0.2|1.2|roma tomato
`},
{ kind: 'fruit', cat: 'Fruits', diet: 'vegan', rows: `
apple|Apple|52|0.3|13.8|0.2|2.4|seb
apple_green|Apple, green|52|0.4|13.8|0.2|2.8|granny smith
banana|Banana, ripe|89|1.1|22.8|0.3|2.6|kela, robusta banana
banana_red|Banana, red|90|1.3|22|0.3|2.6|lal kela
banana_elaichi|Banana, elaichi (small)|95|1.2|23.5|0.3|2.3|yelakki, poovan
mango|Mango, ripe|60|0.8|15|0.4|1.6|aam
mango_alphonso|Mango, Alphonso|68|0.9|16.5|0.4|1.7|hapus, alphonso aam
mango_kesar|Mango, Kesar|65|0.9|15.8|0.4|1.6|kesar aam
mango_dasheri|Mango, Dasheri|62|0.8|15.2|0.4|1.6|dussehri aam
mango_langra|Mango, Langra|63|0.8|15.4|0.4|1.6|
mango_totapuri|Mango, Totapuri|55|0.6|13.5|0.3|1.4|
orange|Orange|47|0.9|11.8|0.1|2.4|santra, narangi
mosambi|Sweet lime (mosambi)|43|0.8|9.3|0.3|0.5|sathukudi, musambi
kinnow|Kinnow|44|0.8|10.3|0.2|2|mandarin
tangerine|Tangerine|53|0.8|13.3|0.3|1.8|
grapefruit|Grapefruit|42|0.8|10.7|0.1|1.6|
pomelo|Pomelo|38|0.8|9.6|0|1|chakotra
grapes_green|Grapes, green|69|0.7|18|0.2|0.9|angoor
grapes_black|Grapes, black|69|0.7|18|0.2|0.9|kali angoor
pomegranate|Pomegranate|83|1.7|18.7|1.2|4|anar
papaya_ripe|Papaya, ripe|43|0.5|11|0.3|1.7|papita
watermelon|Watermelon|30|0.6|7.6|0.2|0.4|tarbooz
honeydew|Honeydew melon|36|0.5|9.1|0.1|0.8|
cantaloupe|Cantaloupe|34|0.8|8.2|0.2|0.9|
guava_fruit|Guava|68|2.6|14.3|1|5.4|amrood, peru
guava_pink|Guava, pink|68|2.6|14.3|1|5.4|
apricot|Apricot, fresh|48|1.4|11.1|0.4|2|khubani
cherry|Cherries|63|1.1|16|0.2|2.1|
raspberry|Raspberries|52|1.2|11.9|0.7|6.5|
blackberry|Blackberries|43|1.4|9.6|0.5|5.3|
cranberry|Cranberries|46|0.4|12.2|0.1|4.6|
gooseberry|Gooseberry (amla)|44|0.9|10.2|0.6|4.3|amla, indian gooseberry, nellikai
jamun|Jamun (black plum)|60|0.7|14|0.2|0.6|java plum, jambul, naval
ber|Ber (Indian jujube)|79|1.2|20.2|0.2|0|elandhapazham, bor, regi pandu
wood_apple|Wood apple (bael/kaith)|134|1.8|31.8|0.3|2.9|bael, kaitha, vilvam
star_fruit|Star fruit (kamrakh)|31|1|6.7|0.3|2.8|carambola
dragon_fruit|Dragon fruit|60|1.2|13|0|3|pitaya, kamalam
passion_fruit|Passion fruit|97|2.2|23.4|0.7|10.4|
persimmon|Persimmon|70|0.6|18.6|0.2|3.6|
mulberry|Mulberries|43|1.4|9.8|0.4|1.7|shahtoot
tender_coconut_malai|Tender coconut meat (malai)|60|1.1|6|3.5|1|nariyal malai
nectarine|Nectarine|44|1.1|10.6|0.3|1.7|
quince|Quince|57|0.4|15.3|0.1|1.9|
kiwi_gold|Kiwi, gold|60|1.1|14.2|0.3|1.4|
olives_green|Olives, green|145|1|3.8|15.3|3.3|
olives_black|Olives, black|115|0.8|6.3|10.7|3.2|
tamarillo|Tree tomato|31|2|3.8|0.4|3.3|
amla_dried|Amla, dried|268|4|65|1|12|amla candy base
raisins_black|Raisins, black|299|3.1|79|0.5|3.7|munakka
dates_fresh|Dates, fresh (khajoor)|150|1.3|38|0.1|4|
dates_medjool|Dates, Medjool|277|1.8|75|0.2|6.7|
dates_ajwa|Dates, Ajwa|277|2|74|0.4|7|
figs_dried|Figs, dried (anjeer)|249|3.3|64|0.9|9.8|
apricots_dried|Apricots, dried|241|3.4|63|0.5|7.3|jardalu
prunes|Prunes|240|2.2|64|0.4|7.1|dried plums, aloo bukhara dried
cranberries_dried|Cranberries, dried|308|0.1|82|1.4|5.3|
mango_dried|Mango, dried|319|2.5|78|1.2|2.4|aam papad base
banana_dried|Banana, dried|346|3.9|88|1.8|9.9|
`},
{ kind: 'grain', cat: 'Grains & cereals', diet: 'vegan', rows: `
rice_basmati|Rice, basmati, raw|349|8|77.5|0.5|1.3|basmati chawal
rice_parboiled|Rice, parboiled, raw|346|6.8|78.2|0.5|0.2|usna rice, sella rice
rice_red|Rice, red (matta), raw|350|7.5|76|2.7|3.5|kerala matta rice, red chawal
rice_black|Rice, black, raw|356|8.5|75|3.5|4.9|forbidden rice, chak-hao
rice_wild|Wild rice, raw|357|14.7|75|1.1|6.2|
rice_jasmine|Rice, jasmine, raw|350|7|78|0.6|1|thai rice
rice_sona|Rice, sona masoori, raw|345|7|78|0.5|0.5|
rice_short|Rice, short grain (sushi), raw|358|6.5|79.3|0.5|0.3|sticky rice
wheat_whole|Wheat grain, whole|340|13.2|71.2|2.5|12.2|gehun
dalia|Broken wheat (dalia)|342|11.5|74|1.5|12|cracked wheat, lapsi, daliya
barley|Barley, pearled|352|9.9|77.7|1.2|15.6|jau
barley_flour|Barley flour|345|10.5|74|1.9|10|jau atta
millet_foxtail|Foxtail millet (kangni)|331|12.3|60.9|4.3|8|kangni, thinai, korra
millet_kodo|Kodo millet|309|8.3|65.9|1.4|9|varagu, kodra
millet_little|Little millet (kutki)|329|7.7|67|4.7|7.6|samai, kutki
millet_barnyard|Barnyard millet (sama)|307|11.2|65.5|3.6|10.1|sanwa, jhangora, kuthiraivali
millet_proso|Proso millet (cheena)|356|12.5|70.4|1.1|8.5|cheena, panivaragu
millet_browntop|Browntop millet|320|11.5|65|4|12.5|korale
amaranth_grain|Amaranth grain (rajgira)|371|13.6|65.2|7|6.7|ramdana, rajgira, thotakura seeds
buckwheat_flour|Buckwheat flour (kuttu)|335|13.3|70.6|3.4|10|kuttu atta
buckwheat|Buckwheat groats|343|13.3|71.5|3.4|10|kasha
rye|Rye, whole grain|338|10.3|75.9|1.6|15.1|
rye_flour|Rye flour|325|9|76|1.7|15|
spelt|Spelt|338|14.6|70.2|2.4|10.7|
couscous|Couscous, dry|376|12.8|77|0.6|5|
bulgur|Bulgur, dry|342|12.3|75.9|1.3|12.5|
freekeh|Freekeh|325|13|65|2.5|16|
farro|Farro|340|13.5|70|2.5|10|
teff|Teff|367|13.3|73|2.4|8|
sorghum_grain|Sorghum grain|329|11.3|72.1|3.3|6.7|jowar grain
cornmeal|Cornmeal, yellow|362|8.1|76.9|3.9|7.3|polenta meal, corn grits
cornflour|Corn starch|381|0.3|91.3|0.1|0.9|cornflour, arrowroot substitute
corn_flakes|Corn flakes|357|7.5|84|0.4|3.3|cornflakes
muesli|Muesli, no sugar|340|10|66|5.9|8|
granola|Granola|471|10|64|20|5.3|
poha_red|Poha, red (thick)|350|7|77|1.2|2.5|red aval
murmura|Puffed rice (murmura)|402|6.7|87|1.5|1.3|mamra, borugulu, pori, kurmura
puffed_wheat|Puffed wheat|365|15|74|1.9|9|
roasted_oats|Oats, steel cut|379|13.2|67.7|6.5|10.1|
oat_bran|Oat bran|246|17.3|66.2|7|15.4|
oat_flour|Oat flour|404|14.7|65.7|9.1|6.5|
wheat_bran|Wheat bran|216|15.5|64.5|4.3|42.8|chokar
wheat_germ|Wheat germ|360|23.2|51.8|9.7|13.2|
rice_flour|Rice flour|366|6|80|1.4|2.4|chawal ka atta, arisi maavu
tapioca_pearls|Tapioca pearls (sabudana)|358|0.2|88.7|0.0|0.9|sago
tapioca_flour|Tapioca flour|358|0.2|88.7|0|0.9|
water_chestnut_flour|Water chestnut flour (singhara atta)|355|3|85|0.5|3|singhare ka atta
arrowroot|Arrowroot powder|357|0.3|88|0.1|3.4|
multigrain_flour|Multigrain flour|345|12.5|67|3.3|9|multigrain atta
noodles_dry|Noodles, wheat, dry|371|13|75|1.5|3.4|
noodles_rice|Rice noodles, dry|364|3.4|83|0.6|1.6|rice vermicelli, bun
noodles_egg|Egg noodles, dry|384|14|71|4.4|3.3|
glass_noodles|Glass noodles (mung bean), dry|351|0.2|86|0.1|0.5|cellophane noodles
soba|Soba noodles, dry|336|14|74|0.9|3.2|
pasta_whole|Pasta, whole wheat, dry|348|14.6|71|2.5|8|
spaghetti|Spaghetti, dry|371|13|75|1.5|3.2|
macaroni|Macaroni, dry|371|13|75|1.5|3.2|
penne|Penne, dry|371|13|75|1.5|3.2|
fusilli|Fusilli, dry|371|13|75|1.5|3.2|
lasagna_sheet|Lasagna sheets, dry|371|13|75|1.5|3.2|
ramen_noodles|Instant noodles (cake, no seasoning)|450|9|63|17.5|2.4|
`},
{ kind: 'pulse', cat: 'Pulses & legumes', diet: 'vegan', rows: `
urad_whole|Urad (black gram), whole|347|24|59|1.4|18|sabut urad, kaali dal
urad_split_white|Urad dal, split and skinned|347|24|59|1.4|18|dhuli urad
masoor_whole|Masoor, whole (brown lentil)|343|25|60|1.1|11|sabut masoor
matki|Moth beans (matki)|330|23.6|56.5|1.6|4.5|moth, matki, mat bean
kulthi|Horse gram (kulthi)|321|22|57|0.5|5.3|kollu, ulavalu, hurali
vaal|Field beans (vaal/val)|330|22|57|1.5|10|avarekalu, mochai
green_peas_dry|Green peas, dried|345|22.5|62.5|1.4|15|hara matar dry, vatana
white_peas|Yellow/white peas, dried|345|22.5|62.5|1.4|15|safed vatana, matar dal
split_peas|Split peas|341|24.5|60.4|1.2|25.5|
soybean|Soybeans, dry|446|36.5|30.2|19.9|9.3|bhatt, soya bean
edamame|Edamame (green soybeans)|121|11.9|8.9|5.2|5.2|
white_bean|White beans, dry|333|23.4|60.3|0.9|15.2|
navy_bean|Navy beans, dry|337|22.3|60.8|1.5|15.3|
pinto|Pinto beans, dry|347|21.4|62.6|1.2|15.5|
black_bean|Black beans, dry|341|21.6|62.4|1.4|15.5|
lima|Lima beans, dry|338|21.5|63.4|0.7|19|
cannellini|Cannellini beans, dry|333|23.4|60.3|0.9|15.2|
adzuki|Adzuki beans, dry|329|19.9|62.9|0.5|12.7|
lentil_green|Lentils, green, dry|352|24.6|63.4|1.1|10.7|
lentil_brown|Lentils, brown, dry|353|25.8|60.1|1.1|30.5|
lentil_black|Lentils, black beluga, dry|350|25|60|1.5|11|
fava|Fava beans, dry|341|26.1|58.3|1.5|25|broad beans dry
chana_roasted|Roasted chana (bhuna)|369|22.5|58|5.2|17.5|bhuna chana, roasted gram
chana_green|Green chickpeas (hara chana)|139|7|21|2|6|choliya, harbhara
mung_sprouts|Moong sprouts|30|3|6|0.2|1.8|sprouted moong
chana_sprouts|Chana sprouts|120|7|17|1.5|5|sprouted chana
lentil_sprouts|Lentil sprouts|106|9|22.1|0.6|0|
toor_green|Pigeon peas, green (toor fresh)|136|7.2|23.7|1.6|5.1|hara toor, tuvar lilva
hyacinth_bean|Hyacinth beans (sem dried)|325|23|60|1.5|8|
cowpea_dry|Cowpeas, dry|336|23.5|60|1.3|10.6|
mothbean_sprouts|Moth bean sprouts|100|7|18|0.5|3|
rice_bean|Rice beans|330|20|62|1.5|11|
soy_flour|Soy flour, full fat|436|34.5|35|20.7|9.6|soya atta
soy_granules|Soya granules, dry|345|52|33|0.5|13|soya mince, tvp
`},
{ kind: 'nut', cat: 'Nuts & seeds', diet: 'vegan', rows: `
almond_roasted|Almonds, roasted|597|22|19|52|11.8|bhuna badam
hazelnut|Hazelnuts|628|15|16.7|60.8|9.7|
pecan|Pecans|691|9.2|13.9|72|9.6|
macadamia|Macadamia nuts|718|7.9|13.8|75.8|8.6|
brazil_nut|Brazil nuts|659|14.3|11.7|67.1|7.5|
pine_nut|Pine nuts (chilgoza)|673|13.7|13.1|68.4|3.7|chilgoza
peanut_roasted|Peanuts, roasted|585|23.7|21.5|49.7|8|bhuna moongphali
chestnut|Chestnuts, roasted|245|3.2|53|2.2|5|
cashew_roasted|Cashews, roasted|574|15.3|32.7|46.4|3|
pistachio_roasted|Pistachios, roasted|572|21|28|46|10.3|
sesame_black|Sesame seeds, black|573|17|23|50|12|kala til
watermelon_seeds|Watermelon seeds (magaz)|557|28|15|47|0.5|char magaz, magaj
poppy_seeds|Poppy seeds (khus khus)|525|18|28|42|19.5|posto, gasagase
hemp_seeds|Hemp seeds|553|31.6|8.7|48.8|4|
lotus_seeds|Lotus seeds (makhana), raw|347|9.7|76.9|0.1|14.5|fox nuts, phool makhana, gorgon nut
makhana_roasted|Makhana, dry roasted|350|10|75|0.5|7|roasted fox nuts
charoli|Charoli (chironji)|656|19|12|59|3|chironji
sabja|Sabja seeds (basil seeds)|442|14|65|25|40|tukmaria, falooda seeds
flax_ground|Flaxseed meal|534|18.3|29|42|27|ground alsi
almond_flour|Almond flour|571|21.4|21.4|50|10.7|badam atta
almond_butter|Almond butter|614|21|19|56|10|
cashew_butter|Cashew butter|587|17.6|27.6|49.4|2|
peanut_butter_crunchy|Peanut butter, crunchy|597|24|19|51|6|
peanut_butter_natural|Peanut butter, natural (no sugar)|588|25|20|50|6|
tahini|Tahini (sesame paste)|595|17|21.2|53.8|9.3|til paste
sunflower_butter|Sunflower seed butter|617|17.3|23|55.5|6|
hazelnut_spread|Chocolate hazelnut spread|539|6|57.5|31|3.4|
coconut_desiccated|Coconut, desiccated|660|6.9|23.7|64.5|16.3|dry coconut powder
coconut_flour|Coconut flour|400|18|60|14|40|
coconut_cream|Coconut cream|330|3.6|6.6|34.7|2.2|
`},
{ kind: 'dairy', cat: 'Dairy & eggs', diet: 'veg', rows: `
milk_toned|Milk, toned|58|3.1|4.7|3|0|toned doodh
milk_double_toned|Milk, double toned|45|3.1|4.7|1.5|0|dtm milk
milk_skim|Milk, skimmed|34|3.4|5|0.1|0|fat free milk
milk_buffalo|Milk, buffalo|97|3.7|5.2|6.9|0|bhains ka doodh
milk_goat|Milk, goat|69|3.6|4.5|4.1|0|bakri ka doodh
milk_a2|Milk, A2 cow|62|3.2|4.8|3.4|0|desi cow milk
milk_condensed|Milk, sweetened condensed|321|7.9|54.4|8.7|0|milkmaid-style
milk_evaporated|Milk, evaporated|134|6.8|10.0|7.6|0|
milk_powder_whole|Milk powder, whole|496|26.3|38.4|26.7|0|
milk_powder_skim|Milk powder, skimmed|362|36.2|52.2|0.8|0|
curd_low_fat|Curd (dahi), low fat|45|3.8|5.2|1|0|low fat dahi
curd_hung|Hung curd (greek-style dahi)|98|8|4|5.5|0|chakka, strained curd
curd_buffalo|Curd (dahi), buffalo milk|98|3.8|5.2|6.5|0|
yogurt_plain|Yogurt, plain, whole milk|61|3.5|4.7|3.3|0|
yogurt_greek_full|Greek yogurt, full fat|97|9|4|5|0|
yogurt_greek_low|Greek yogurt, low fat|73|10|3.9|2|0|
yogurt_greek_nonfat|Greek yogurt, non-fat|59|10.2|3.6|0.4|0|
skyr|Skyr|63|11|4|0.2|0|
kefir|Kefir|55|3.3|4.5|3|0|
lassi_sweet_base|Lassi, sweet (plain)|75|2.8|13|1.5|0|meethi lassi
lassi_salted_base|Lassi, salted|45|2.5|4|2|0|namkeen lassi
chaas|Buttermilk, spiced (chaas)|25|1.5|3|0.8|0|mattha, majjiga, moru, ghol
paneer_low_fat|Paneer, low fat|190|20|4|10|0|toned milk paneer
chhena|Chhena (fresh)|240|15|5|18|0|chenna, cottage cheese fresh
cottage_cheese|Cottage cheese, low fat|72|12.4|2.7|1|0|
ricotta|Ricotta cheese|174|11.3|3|13|0|
mozzarella|Mozzarella, whole milk|300|22.2|2.2|22.4|0|
mozzarella_part_skim|Mozzarella, part skim|254|24.3|2.8|15.9|0|
cheddar|Cheddar cheese|403|24.9|1.3|33.1|0|
parmesan|Parmesan cheese|431|38.5|4.1|28.6|0|
feta|Feta cheese|264|14.2|4.1|21.5|0|
gouda|Gouda cheese|356|25|2.2|27.4|0|
swiss_cheese|Swiss cheese|380|26.9|5.4|27.8|0|
cream_cheese|Cream cheese|342|5.9|4.1|34.2|0|
cheese_spread|Cheese spread|290|12|8|23|0|
brie|Brie|334|20.8|0.5|27.7|0|
blue_cheese|Blue cheese|353|21.4|2.3|28.7|0|
halloumi|Halloumi|321|21|2.2|25|0|
provolone|Provolone|351|25.6|2.1|26.6|0|
goat_cheese|Goat cheese, soft|364|21.6|0.1|29.8|0|
butter_salted|Butter, salted|717|0.9|0.1|81|0|
butter_unsalted|Butter, unsalted|717|0.9|0.1|81|0|
ghee_cow|Ghee, cow|900|0|0|100|0|desi ghee
ghee_buffalo|Ghee, buffalo|900|0|0|100|0|
cream_single|Cream, single|195|2.7|3.8|19|0|
cream_double|Cream, double|467|1.7|2.4|50|0|
cream_whipping|Cream, whipping|345|2.1|2.8|37|0|
sour_cream|Sour cream|198|2.4|4.6|19.4|0|
malai|Malai (milk cream)|292|2.5|3.5|30|0|
rabri_base|Rabri|220|7|23|11|0|
ice_cream_vanilla|Ice cream, vanilla|207|3.5|23.6|11|0.7|
ice_cream_chocolate|Ice cream, chocolate|216|3.8|28.2|11|1.2|
frozen_yogurt|Frozen yogurt|159|4|24|5|0|
whey_liquid|Whey, liquid|27|0.9|5.2|0.4|0|paneer water
egg_white|Egg white, raw|52|10.9|0.7|0.2|0|
egg_yolk|Egg yolk, raw|322|15.9|3.6|26.5|0|
egg_duck|Egg, duck, raw|185|12.8|1.5|13.8|0|batakh ka anda
egg_quail|Egg, quail, raw|158|13|0.4|11.1|0|bater anda
egg_powder|Egg powder, whole|594|48|4|42|0|
`},
{ kind: 'poultry', cat: 'Poultry', diet: 'nonveg', rows: `
chicken_thigh_raw|Chicken thigh, raw, skinless|121|19.7|0|4.1|0|boneless thigh
chicken_thigh_skin|Chicken thigh, raw, with skin|209|17|0|15.3|0|
chicken_drumstick|Chicken drumstick, raw, with skin|161|17.5|0|9.2|0|leg piece
chicken_wing|Chicken wings, raw, with skin|203|17.5|0|14.1|0|
chicken_whole|Chicken, whole, raw (edible portion)|172|16|0|11|0|
chicken_liver|Chicken liver, raw|119|16.9|0.7|4.8|0|kaleji
chicken_gizzard|Chicken gizzard, raw|94|17.7|0|2.1|0|
chicken_keema|Chicken mince, raw|143|17.4|0|8.1|0|chicken kheema
chicken_breast_skin|Chicken breast, raw, with skin|172|20.8|0|9.3|0|
turkey_breast|Turkey breast, raw|114|23.7|0|1.5|0|
turkey_mince|Turkey mince, raw|150|19.7|0|8|0|
duck_meat|Duck, raw, meat only|132|18.3|0|5.9|0|
quail_meat|Quail, raw|134|21.8|0|4.5|0|bater
country_chicken|Country chicken (desi murgi), raw|140|20.5|0|6|0|desi murgi, naati koli
`},
{ kind: 'redmeat', cat: 'Red meat', diet: 'nonveg', rows: `
mutton_leg|Mutton leg, raw|143|20.5|0|6.5|0|raan
mutton_shoulder|Mutton shoulder, raw|170|18.5|0|10|0|
mutton_ribs|Mutton ribs (chops), raw|230|17|0|18|0|chaap
mutton_keema|Mutton mince, raw|215|17.5|0|16|0|keema, kheema
mutton_liver|Mutton liver, raw|135|20.4|3.9|3.6|0|kaleji, kalija
mutton_brain|Mutton brain, raw|123|10.3|0|8.6|0|bheja
mutton_paya|Mutton trotters (paya), raw|200|18|0|14|0|trotters
lamb_chop|Lamb chop, raw|282|16.3|0|23.4|0|
lamb_leg|Lamb leg, raw|205|18|0|14.5|0|
beef_sirloin|Beef sirloin, raw|183|20.8|0|10.5|0|
beef_ribeye|Beef ribeye, raw|291|18.9|0|23.4|0|
beef_tenderloin|Beef tenderloin, raw|218|20.2|0|14.5|0|
beef_mince_lean|Beef mince, lean (5% fat), raw|137|21.4|0|5|0|
beef_mince|Beef mince, 15% fat, raw|215|18.6|0|15|0|
beef_liver|Beef liver, raw|135|20.4|3.9|3.6|0|
buffalo_meat|Buffalo meat, raw|99|22.6|0|1|0|carabeef, bhains ka gosht
pork_loin|Pork loin, raw|143|21|0|5.8|0|
pork_belly|Pork belly, raw|518|9.3|0|53|0|
pork_shoulder|Pork shoulder, raw|236|17.3|0|18.5|0|
pork_mince|Pork mince, raw|263|16.9|0|21.2|0|
ham|Ham, cooked|145|20.9|1.5|5.5|0|
bacon|Bacon, cooked|541|37|1.4|42|0|
sausage_pork|Pork sausage, cooked|301|13|2|27|0|
sausage_chicken|Chicken sausage, cooked|200|14|3|15|0|
salami|Salami|336|21|1.2|27|0|
rabbit|Rabbit meat, raw|136|20.1|0|5.5|0|
venison|Venison, raw|120|22.9|0|2.4|0|
`},
{ kind: 'fish', cat: 'Fish', diet: 'nonveg', rows: `
catla|Catla fish, raw|111|19.5|0|3|0|bhakur, katla
mrigal|Mrigal fish, raw|111|18|0|3.5|0|mrigala, naini
hilsa|Hilsa (ilish), raw|273|18.5|0|22|0|ilish, palla, pulasa
pomfret_black|Pomfret, black, raw|96|17|0|2.7|0|halwa
pomfret_white|Pomfret, silver, raw|100|18|0|2.8|0|paplet, avoli
surmai|Kingfish / seer (surmai), raw|110|20|0|3|0|vanjaram, neymeen, iswan
bombay_duck|Bombay duck (bombil), raw|65|13|0|1|0|bombil, loitte
mackerel|Mackerel (bangda), raw|205|18.6|0|13.9|0|bangda, ayala, kanangeluthi
sardine|Sardine (mathi), raw|135|20.9|0|4.5|0|mathi, tarli, chaalai
anchovy|Anchovy (nethili), raw|131|20.4|0|4.8|0|nethili, kozhuva
tuna_fresh|Tuna, fresh, raw|109|24.4|0|0.5|0|choora
tilapia|Tilapia, raw|96|20.1|0|1.7|0|
basa|Basa (pangasius), raw|90|15.5|0|3|0|pangas
cod|Cod, raw|82|17.8|0|0.7|0|
haddock|Haddock, raw|74|16.3|0|0.6|0|
trout|Trout, raw|119|20.5|0|3.5|0|
snapper|Snapper, raw|100|20.5|0|1.3|0|rawas
barramundi|Barramundi / bhetki, raw|98|20|0|1.5|0|bhetki, kakkha
mahi_mahi|Mahi mahi, raw|85|18.5|0|0.7|0|
herring|Herring, raw|158|18|0|9|0|
carp|Carp, raw|127|17.8|0|5.6|0|common carp
singhi|Singhi (stinging catfish), raw|94|18|0|2|0|shingi, hingi
magur|Magur (catfish), raw|101|17.5|0|3|0|walking catfish, kuruvai
tangra|Tangra, raw|97|17|0|3|0|
pabda|Pabda, raw|98|18|0|2.5|0|
koi|Koi (climbing perch), raw|108|17|0|4|0|
bata|Bata, raw|100|17|0|3|0|
mullet|Mullet (madavi), raw|117|19.4|0|3.8|0|
ribbon_fish|Ribbon fish (bala), raw|110|18|0|3.6|0|
silver_belly|Silver belly (kozhi), raw|90|17|0|2|0|
smoked_salmon|Smoked salmon|117|18.3|0|4.3|0|
tuna_canned_oil|Tuna, canned in oil|198|29|0|8.2|0|
sardine_canned|Sardines, canned in oil|208|24.6|0|11.5|0|
dried_fish|Dried fish (sukha machhli)|290|62|0|3|0|karuvadu, sutki, nona ilish
`},
{ kind: 'shellfish', cat: 'Seafood', diet: 'nonveg', rows: `
tiger_prawn|Tiger prawn, raw|85|17.6|0.9|0.9|0|jumbo prawn, bagda
shrimp_small|Shrimp, small, raw|85|17.6|0.9|0.9|0|kolambi, sukhat
crab|Crab, raw|87|18.1|0|1.1|0|kekda, nandu
lobster|Lobster, raw|89|19|0.5|0.9|0|
squid|Squid, raw|92|15.6|3.1|1.4|0|calamari, mushi
octopus|Octopus, raw|82|14.9|2.2|1|0|
oyster|Oysters, raw|68|7|3.9|2.5|0|
mussel|Mussels, raw|86|11.9|3.7|2.2|0|kallummakkaya, tisrya
clam|Clams, raw|74|12.8|2.6|1|0|
scallop|Scallops, raw|88|16.8|2.4|0.8|0|
cuttlefish|Cuttlefish, raw|79|16.2|0.8|0.7|0|
`},
{ kind: 'plantprotein', cat: 'Soy & plant protein', diet: 'vegan', rows: `
tofu_soft|Tofu, soft|61|6.6|1.2|3.5|0.2|silken tofu
tofu_extra_firm|Tofu, extra firm|91|10|2|5|0.5|
tempeh|Tempeh|192|20.3|7.6|10.8|0|
seitan|Seitan|370|75|14|1.9|0.6|wheat gluten
soya_milk_plain|Soy milk, unsweetened|33|2.9|1.7|1.6|0.4|soya doodh
soya_chaap|Soya chaap|165|17|10|6|3|
tvp|Textured vegetable protein, dry|333|50|30|1|17|
jackfruit_meat|Jackfruit, young (meat substitute)|35|2.8|7.3|0.5|2.6|
mycoprotein|Mycoprotein (mushroom-protein mince)|85|11|2|2.9|6|
pea_protein|Pea protein isolate|377|80|7|6|3|
hemp_protein|Hemp protein powder|390|50|24|10|14|
`},
{ kind: 'oil', cat: 'Oils & fats', diet: 'vegan', rows: `
oil_sunflower|Sunflower oil|884|0|0|100|0|surajmukhi tel
oil_groundnut|Groundnut oil|884|0|0|100|0|peanut oil, mungfali tel
oil_sesame|Sesame oil (gingelly)|884|0|0|100|0|til ka tel, nallennai
oil_rice_bran|Rice bran oil|884|0|0|100|0|
oil_soybean|Soybean oil|884|0|0|100|0|
oil_canola|Canola oil|884|0|0|100|0|rapeseed oil
oil_palm|Palm oil|884|0|0|100|0|
oil_flax|Flaxseed oil|884|0|0|100|0|
oil_avocado|Avocado oil|884|0|0|100|0|
oil_cottonseed|Cottonseed oil|884|0|0|100|0|
vanaspati|Vanaspati (hydrogenated fat)|900|0|0|100|0|dalda
margarine|Margarine|717|0.2|0.7|80.5|0|
lard|Lard|902|0|0|100|0|pork fat
mayonnaise|Mayonnaise|680|1|0.6|75|0|mayo|egg
`},
{ kind: 'sweetener', cat: 'Sugars & sweeteners', diet: 'vegan', rows: `
sugar_white|Sugar, white|387|0|100|0|0|cheeni, chini
sugar_brown|Sugar, brown|380|0.1|98|0|0|
sugar_powdered|Sugar, powdered (icing)|389|0|99.8|0|0|boora, pisi hui cheeni
sugar_raw|Sugar, raw (demerara)|376|0|97|0|0|khandsari
mishri|Rock sugar (mishri)|387|0|100|0|0|misri, kalkandu
jaggery_palm|Jaggery, palm (karupatti)|385|0.5|97|0|0|nolen gur, karuppatti, tad gur
jaggery_date|Jaggery, date (khejur gur)|370|0.5|95|0|0|patali gur
honey_raw|Honey, raw|304|0.3|82.4|0|0.2|shahad|veg
maple_syrup|Maple syrup|260|0|67|0.1|0|
agave|Agave syrup|310|0.1|76.4|0.5|0.2|
molasses|Molasses|290|0|75|0.1|0|
date_syrup|Date syrup|300|1|75|0|1.5|khajoor syrup
glucose_powder|Glucose powder|380|0|95|0|0|glucon-d style
corn_syrup|Corn syrup|286|0|77|0|0|
`},
{ kind: 'spice', cat: 'Spices & herbs', diet: 'vegan', rows: `
coriander_seed|Coriander seeds (dhania)|298|12.4|55|17.8|41.9|dhaniya, malli
coriander_powder|Coriander powder|298|12.4|55|17.8|41.9|dhania powder
black_pepper|Black pepper|251|10.4|64|3.3|25.3|kali mirch, milagu
white_pepper|White pepper|296|10.4|69|2.1|26.2|
cardamom|Cardamom, green (elaichi)|311|10.8|68.5|6.7|28|elaichi, elakkai
cinnamon|Cinnamon (dalchini)|247|4|80.6|1.2|53.1|dalchini, pattai
clove|Cloves (laung)|274|6|65.5|13|33.9|laung, kirambu
fennel_seed|Fennel seeds (saunf)|345|15.8|52.3|14.9|39.8|saunf, perun seeragam
fenugreek_seed|Fenugreek seeds (methi dana)|323|23|58.4|6.4|24.6|methi seeds, uluva
ajwain|Carom seeds (ajwain)|305|15.9|43.2|25.5|39.9|omam, vamu
hing|Asafoetida (hing)|297|4|68|1.1|4|perungayam
bay_leaf|Bay leaf (tej patta)|313|7.6|75|8.4|26.3|tejpatta
nutmeg|Nutmeg (jaiphal)|525|5.8|49.3|36.3|20.8|jaiphal
mace|Mace (javitri)|475|6.7|50.5|32.4|20.2|javitri
saffron|Saffron (kesar)|310|11.4|65.4|5.9|3.9|kesar, zafran
paprika|Paprika|282|14.1|54|12.9|34.9|kashmiri chilli powder
kashmiri_chilli|Kashmiri chilli powder|282|13.5|49.7|14.3|34.8|deghi mirch
black_cardamom|Black cardamom (badi elaichi)|300|10|65|6|28|badi elaichi
star_anise|Star anise (chakri phool)|337|17.6|50|15.9|14.6|
oregano|Oregano, dried|265|9|68.9|4.3|42.5|
thyme|Thyme, dried|276|9.1|63.9|7.4|37|
rosemary|Rosemary, dried|331|4.9|64.1|15.2|42.6|
chaat_masala|Chaat masala|250|10|50|6|25|
garam_masala|Garam masala|379|15|45|15|33|
sambar_powder|Sambar powder|330|13|55|9|30|
rasam_powder|Rasam powder|320|12|55|8|28|
panch_phoron|Panch phoron|380|17|50|17|30|bengali five spice
kasuri_methi|Kasuri methi (dried fenugreek leaves)|323|23|58|6.4|24|
amchur|Amchur (dry mango powder)|320|3|78|2|18|aamchoor
black_salt|Black salt (kala namak)|0|0|0|0|0|
salt|Salt|0|0|0|0|0|namak, uppu
`},
{ kind: 'condiment', cat: 'Sauces & condiments', diet: 'vegan', rows: `
ketchup|Tomato ketchup|101|1|25.8|0.1|0.3|
soy_sauce|Soy sauce|53|8.1|4.9|0.6|0.8|
vinegar|Vinegar|18|0|0.04|0|0|sirka
chilli_sauce|Red chilli sauce|70|1.5|15|0.5|2|
schezwan_sauce|Schezwan sauce|110|2|16|4.5|2|
green_chutney|Green chutney (coriander-mint)|40|2|6|1|2|hari chutney
tamarind_chutney|Tamarind chutney (imli)|170|1|42|0.3|3|meethi chutney, saunth
mint_raita_base|Raita (plain)|60|3|5|3|0|
pesto|Pesto|470|5|4|48|2|
salsa|Salsa|36|1.5|7|0.2|1.9|
hummus|Hummus|166|7.9|14.3|9.6|6|
guacamole|Guacamole|160|2|8.5|14.7|6.7|
mustard_sauce|Mustard sauce|66|4.4|5.8|3.3|3.3|
bbq_sauce|Barbecue sauce|172|0.8|40|0.6|0.9|
worcestershire|Worcestershire sauce|78|0|19.5|0|0|
pickle_mango|Mango pickle (aam ka achar)|150|1.5|10|12|3|avakaya, achar
pickle_lime|Lime pickle (nimbu achar)|90|1.5|10|5|3|
pickle_mixed|Mixed vegetable pickle|120|1.5|9|9|3|
pickle_chilli|Green chilli pickle|110|2|8|8|4|
coconut_chutney_base|Coconut chutney|180|2.5|8|16|4|
peanut_chutney|Peanut chutney|300|12|12|23|4|
tomato_puree|Tomato puree|38|1.7|8.4|0.2|1.5|
tomato_paste|Tomato paste|82|4.3|19|0.5|4.1|
`},
{ kind: 'bakery', cat: 'Bread & bakery', diet: 'veg', rows: `
bread_brown|Bread, brown (slices)|259|10|45|3.5|5|
bread_multigrain|Bread, multigrain|265|12.5|43|4.2|6|
bread_whole_wheat|Bread, whole wheat|247|13|41|3.4|7|
bread_sourdough|Bread, sourdough|289|11.8|56|1.7|2.4|
bread_milk|Bread, milk|290|9|52|4.5|2.5|
pita|Pita bread|275|9.1|55.7|1.2|2.2|
tortilla_wheat|Tortilla, wheat|312|8.5|51.6|8|2.9|
tortilla_corn|Tortilla, corn|218|5.7|44.6|2.9|6.3|
bagel|Bagel|257|10|50|1.6|2.1|
croissant|Croissant|406|8.2|45.8|21|2.6||egg
baguette|Baguette|270|9.5|55.5|1.7|2.9|
pav|Pav (dinner roll)|270|8.5|50|3.8|2.5|ladi pav
burger_bun|Burger bun|270|9|49|4|2.4|
hot_dog_bun|Hot dog bun|279|9.9|50|4.5|2.5|
rusk|Rusk (toast)|407|11|73|7.7|3|
cream_cracker|Cream crackers|430|9.5|70|12|2.5|
digestive|Digestive biscuit|480|7|65|21|3.5|
marie|Marie biscuit|440|8|76|11.5|2|
cookie_oat|Oat cookie|430|6|68|15|4|
cookie_choc_chip|Chocolate chip cookie|488|5.5|64|24|2.3||egg
cake_plain|Cake, plain (sponge)|300|5|55|7|1||egg
cake_choc|Cake, chocolate|371|5|53|16|2.5||egg
muffin|Muffin, blueberry|265|4.5|38|11|1.4||egg
doughnut|Doughnut|452|4.9|51|25|1.7||egg
brownie|Brownie|405|4.6|57|18|2.5||egg
pizza_base|Pizza base|270|8|52|3|2.4|
puff_pastry|Puff pastry|558|7|45.7|38.5|1.8|
phyllo|Phyllo dough|299|8|56|3.6|2|filo
papad_raw|Papad (uncooked)|371|25.6|53.5|3.3|18.6|papadum, appalam
papad_roasted|Papad, roasted|371|25.6|53.5|3.3|18.6|
khakhra|Khakhra|390|11|68|8|8|
bhakri_flour|Bhakri (jowar)|349|10.4|72.6|1.9|1.6|
`},
{ kind: 'snack', cat: 'Snacks', diet: 'veg', rows: `
chips_potato|Potato chips|536|7|53|35|4.8|wafers, aloo chips
chips_banana|Banana chips|519|2.3|58.4|33.6|7.7|kele ke chips, nendran chips
tortilla_chips|Tortilla chips|489|7.5|63|23.4|5|nachos
popcorn_plain|Popcorn, air-popped|387|12.9|77.8|4.5|14.5|
popcorn_butter|Popcorn, with butter|500|9|57|28|10|
bhujia|Bhujia (sev)|520|14|45|32|8|aloo bhujia, bikaneri bhujia
sev|Sev (besan)|510|14|46|30|8|
mixture|Namkeen mixture|500|12|50|28|6|chivda mix
murukku|Murukku|470|10|55|23|4|chakli
chakli|Chakli|470|10|55|23|4|
mathri|Mathri|480|8|55|26|3|
namak_pare|Namak pare|480|8|58|24|2|
banana_chips_kerala|Banana chips, Kerala (coconut oil)|519|2.3|58.4|33.6|7.7|
roasted_peanuts_salted|Peanuts, roasted and salted|585|23.7|21.5|49.7|8|
trail_mix|Trail mix (nuts and raisins)|462|13|44|29|5|
energy_bar|Energy bar (oats and dates, generic)|400|8|65|12|6|
protein_bar|Protein bar (generic, 20 g protein)|370|33|35|11|6|
granola_bar|Granola bar|471|10|64|20|5.3|
chikki_peanut|Chikki, peanut|520|13|58|27|4|
rice_cake|Rice cake|387|8|81.5|2.8|4.2|
rice_cracker|Rice crackers|410|7|81|7|1|
pretzel|Pretzels|380|10|80|3|3|
nachos_cheese|Nachos with cheese sauce|345|8|36|19|3|
french_fries|French fries, fried|312|3.4|41.4|14.7|3.8|
potato_wedges|Potato wedges, baked|150|3|27|3.5|3|
`},
{ kind: 'beverage', cat: 'Beverages', diet: 'vegan', rows: `
tea_black|Tea, black, brewed|1|0|0.3|0|0|chai patti brew
tea_green|Tea, green, brewed|1|0.2|0|0|0|
coffee_black|Coffee, black, brewed|2|0.3|0|0|0|
coffee_instant_powder|Coffee, instant powder|353|12.2|75|0.5|0|
espresso|Espresso|9|0.1|1.7|0.2|0|
cola|Cola|42|0|10.6|0|0|
lemon_soda|Lemon-lime soda|41|0|10.4|0|0|
energy_drink|Energy drink|45|0|11|0|0|
sports_drink|Sports drink|26|0|6.4|0|0|
electrolyte|Oral rehydration (ORS), made up|13|0|3|0|0|ors
tonic_water|Tonic water|34|0|8.8|0|0|
soda_water|Soda water|0|0|0|0|0|
coconut_water_pure|Coconut water|19|0.7|3.7|0.2|1.1|
almond_milk_plain|Almond milk, unsweetened|15|0.6|0.3|1.2|0.2|
almond_milk_sweet|Almond milk, sweetened|38|0.4|7|1.1|0.3|
oat_milk|Oat milk|45|1|6.7|1.5|0.8|
rice_milk|Rice milk|47|0.3|9.2|1|0.3|
coconut_milk_bev|Coconut milk beverage|31|0.2|2.8|2|0|
soya_milk_sweet|Soy milk, sweetened|54|3.3|6.3|1.8|0.6|
cocoa_powder|Cocoa powder, unsweetened|228|19.6|57.9|13.7|33.2|
chocolate_dark|Dark chocolate (70%)|598|7.8|45.9|42.6|10.9|
chocolate_milk_bar|Milk chocolate|535|7.7|59.4|29.7|3.4|
chocolate_white|White chocolate|539|5.9|59.2|32.1|0.2|
malted_drink_powder|Malted milk drink powder|390|9|78|4|3|horlicks-style, bournvita-style
`},
{ kind: 'supplement', cat: 'Sports nutrition', diet: 'veg', rows: `
whey_concentrate|Whey protein concentrate (80%)|400|78|8|6|0|whey
whey_isolate|Whey protein isolate (90%)|370|90|1|1|0|
whey_hydro|Whey protein hydrolysate|380|85|3|2|0|
casein|Casein protein powder|370|80|5|2|0|micellar casein
mass_gainer|Mass gainer powder|390|20|68|4|2|weight gainer
soy_protein_iso|Soy protein isolate|338|88|2|3.4|0|
rice_protein|Brown rice protein powder|380|80|8|3|1||vegan
collagen|Collagen peptides|360|90|0|0|0|
creatine|Creatine monohydrate|0|0|0|0|0|
bcaa|BCAA powder|0|0|0|0|0|
egg_protein|Egg white protein powder|380|80|4|1|0|
pre_workout|Pre-workout powder (generic)|10|0|2|0|0|
meal_replacement|Meal replacement shake powder|380|30|40|10|6|
protein_cookie|Protein cookie (generic)|380|25|40|13|5|
protein_pancake_mix|Protein pancake mix|365|30|45|6|5|
peanut_powder|Peanut powder (defatted)|400|50|25|13|13|
`},
];
