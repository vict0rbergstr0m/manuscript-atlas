/** English word lists for the prose statistics. All lower case, with straight apostrophes. */
const list = (words: string) => new Set(words.trim().split(/\s+/));

/** Grammatical "glue" words. Used for sticky sentences, and ignored by echoes and repeats. */
export const glueWords = list(`
a about above across after again against all almost along already also although always am among an and another any
anyone anything are aren't around as at away back be became because become been before behind being below beneath
beside between beyond both but by came can can't cannot come could couldn't did didn't do does doesn't doing don't
done down during each either else enough even ever every everyone everything few for from further get gets getting go
goes going gone got had hadn't has hasn't have haven't having he he'd he'll he's her here here's hers herself him
himself his how however i i'd i'll i'm i've if in inside instead into is isn't it it'd it'll it's its itself just
last least less let let's like made make many may maybe me might mine more most much must mustn't my myself near
neither never next no nobody none nor not nothing now of off often on once one only onto or other others our ours
ourselves out outside over own past perhaps quite rather really said same say says seem seemed seems shall she she'd
she'll she's should shouldn't since so some someone something sometimes soon still such than that that's the their
theirs them themselves then there there's these they they'd they'll they're they've thing things this those though
through throughout till to too toward towards under underneath until up upon us very was wasn't way we we'd we'll
we're we've well went were weren't what what's whatever when where whether which while who who's whole whom whose why
will with within without won't would wouldn't yes yet you you'd you'll you're you've your yours yourself yourselves
`);

/** Everyday words whose repetition is normal, so echoes and over-use skip them. */
export const commonWords = list(`
able ask asked asking began begin behind better big bit call called day days door end eye eyes face feel feeling feet
felt find first found gave give given good great half hand hands head heard heart high keep kept knew know known
large later left light little long longer look looked looking looks lost love man matter mean meant men mind moment
moments mother father name need needed new night nodded old open opened part people place put reached right room saw
second see seen set side sir small sound stood stand take taken tell than thank thought three time times told took
tried try turn turned two use used voice want wanted watch watched woman words word work world year years young
`);

export const irregularParticiples = list(`
arisen awoken beaten become begun bent bet bitten bled blown broken bred brought built burnt bought bound cast caught
chosen clung come crept cut dealt dug done drawn dreamt driven drunk eaten fallen fed felt fought found fled flung
forbidden forgotten forgiven forsaken frozen given gone ground grown hung heard hidden hit held hurt kept knelt known
laid led left lent let lain lit lost made meant met mistaken overcome overheard overtaken paid put read ridden rung
risen run said seen sought sold sent set sewn shaken shed shone shot shown shrunk shut sung sunk slain slept slid
slung slit sown spoken sped spent spilt spun spat split spread sprung stood stolen stuck stung struck strung sworn
swept swollen swum swung taken taught torn told thought thrown thrust trodden understood undone upset woken worn woven
wept won wound withdrawn written
`);

/** Words ending in -ed or in an irregular participle form that usually describe a state, not an action done. */
export const stateAdjectives = list(`
tired scared bored excited interested pleased worried married supposed used naked wicked sacred red bed need indeed
hundred ahead instead beloved rugged ragged crooked wretched jagged learned blessed aged done gone left come become
run set shut cut let put
`);

export const beForms = list(`am is are was were be been being isn't aren't wasn't weren't`);
export const betweenPassive = list(`not never also already just still even then all both being once again soon now
  always often only barely nearly first later finally`);

/** Words ending in -ly that are not adverbs, or that carry meaning rarely worth cutting. */
export const notAdverbs = list(`
ally anomaly apply assembly bally belly billy bodily bubbly bully burly butterfly chilly comely comply costly cuddly
curly daily deadly dolly doily early elderly family firefly fly folly friendly frilly gadfly ghastly ghostly gnarly
goodly grisly grizzly heavenly hilly holly holy homely homily imply italy jelly jolly july kindly leisurely lily
likely lively lonely lovely lowly manly measly melancholy mealy monopoly monthly motherly multiply oily only orderly
panoply ply prickly rally rely reply sally seemly shapely sickly silly sly smelly sparkly sprightly stately steely
supply surly tally timely tingly ugly ungainly unholy unlikely unruly unsightly weekly wily wobbly woolly worldly
wrinkly yearly fatherly brotherly sisterly earthly emily lly
`);

export const fillerWords = list(`
actually almost basically certainly completely definitely entirely essentially exactly extremely just literally merely
perhaps pretty quite rather really simply slightly somehow somewhat suddenly totally truly utterly very
`);
export const fillerPhrases = ["a bit", "kind of", "sort of", "began to", "started to", "in order to", "the fact that"];

export const filterWords = list(`
assumed assumes considered considers decided decides felt feels heard hears knew knows noticed notices observed
observes realised realises realized realizes remembered remembers saw sees seemed seems sensed spotted spots
thought thinks watched watches wondered wonders
`);
export const filterPhrases = ["could see", "could hear", "could feel", "could smell", "could taste", "can see", "can hear",
  "can feel", "can smell", "can taste"];

export const senses = {
  sight: list(`bright brightness dark darkness dim glare gleam gleamed glimmer glint glitter glow glowed glowing
    shadow shadows shimmer shine shone flash flashed flicker flickered pale colour color red blue green yellow golden
    silver white black crimson grey gray blur blurred sparkle sparkled`),
  sound: list(`bang banged buzz buzzed chime chimed clang clatter click clicked creak creaked crack cracked crash
    crashed echo echoed groan groaned hiss hissed hum hummed murmur murmured noise rattle rattled roar roared rumble
    rumbled rustle rustled scrape scraped shriek shrieked silence silent snap snapped splash splashed squeal thud
    thudded thump thumped whisper whispered whistle whistled whine whined`),
  touch: list(`burning chill chilled cold coarse cool damp dry freezing frozen gritty hard heat hot icy itch itched
    numb prickle prickled rough sharp slick slimy smooth soft sticky sting stung tender tingle tingled warm warmth
    wet throb throbbed ache ached`),
  smell: list(`acrid aroma foul fragrance fragrant musk musky musty odor odour perfume pungent reek reeked rancid rot
    rotten scent scented smell smelled smelt smoky stench stink stank sniff sniffed`),
  taste: list(`bitter bland brine bitterness flavor flavour metallic salt salty savoury savory sour spicy sweet
    sweetness tang tangy taste tasted tasting`),
};

const verbs = (rows: string) => new Map(rows.trim().split(/\n/).flatMap((row) => {
  const [lemma, ...forms] = row.trim().split(/\s+/);
  return [lemma, ...forms].map((form) => [form, lemma] as const);
}));

/** Verbs of speech, mapped from each form to one name for it. */
export const speechVerbs = verbs(`
said say says
asked ask asks
added add adds
admitted admit admits
agreed agree agrees
announced announce announces
answered answer answers
argued argue argues
barked bark barks
bellowed bellow bellows
began begin begins
breathed breathe breathes
called call calls
chuckled chuckle chuckles
continued continue continues
cried cry cries
croaked croak croaks
demanded demand demands
exclaimed exclaim exclaims
explained explain explains
gasped gasp gasps
groaned groan groans
growled growl growls
grumbled grumble grumbles
hissed hiss hisses
insisted insist insists
interrupted interrupt interrupts
joked joke jokes
laughed laugh laughs
mumbled mumble mumbles
murmured murmur murmurs
muttered mutter mutters
offered offer offers
ordered order orders
pleaded plead pleads
promised promise promises
protested protest protests
repeated repeat repeats
replied reply replies
responded respond responds
roared roar roars
scoffed scoff scoffs
screamed scream screams
shouted shout shouts
sighed sigh sighs
snapped snap snaps
snarled snarl snarls
sobbed sob sobs
spat spit spits
stammered stammer stammers
stated state states
suggested suggest suggests
told tell tells
urged urge urges
warned warn warns
whimpered whimper whimpers
whispered whisper whispers
yelled yell yells
`);

/** Actions sometimes used where a speech verb would go. They only count after a comma inside the quote. */
export const actionVerbs = verbs(`
beamed beam beams
frowned frown frowns
grimaced grimace grimaces
grinned grin grins
nodded nod nods
shrugged shrug shrugs
smiled smile smiles
smirked smirk smirks
winced wince winces
`);

export const abbreviations = list(`mr mrs ms dr prof st sr jr capt lt col sgt gen rev fr mt vs etc no`);

/** Words that are properly capitalised as a title or form of address, and not otherwise. */
export const titleWords = list(`
mom mum mother father dad mama papa grandma grandpa grandmother grandfather uncle aunt brother sister son daughter sir
madam lady lord captain king queen prince princess god master doctor professor general majesty highness boss chief
`);

/** US and UK spellings of the same word, with their common endings. */
function spellingPairs() {
  const pairs: [us: string, uk: string][] = [];
  const add = (us: string, uk: string, endings: string[]) => {
    for (const ending of endings) pairs.push([us + ending, uk + ending]);
  };
  for (const stem of ["arm", "behavi", "cand", "clam", "col", "endeav", "fav", "ferv", "flav", "harb", "hon", "hum",
    "lab", "neighb", "od", "parl", "rum", "savi", "splend", "val", "vap", "vig"]) {
    add(`${stem}or`, `${stem}our`, ["", "s", "ed", "ing", "ful", "able", "less", "er", "ers", "hood", "ite"]);
  }
  for (const stem of ["apolog", "emphas", "memor", "organ", "real", "recogn", "sympath", "critic", "civil", "agon"]) {
    add(`${stem}iz`, `${stem}is`, ["e", "es", "ed", "ing"]);
  }
  for (const [us, uk] of [["center", "centre"], ["theater", "theatre"], ["somber", "sombre"], ["meager", "meagre"],
    ["scepter", "sceptre"], ["specter", "spectre"], ["fiber", "fibre"], ["saber", "sabre"], ["luster", "lustre"]]) {
    add(us, uk, ["", "s"]);
  }
  for (const stem of ["travel", "cancel", "label", "signal", "quarrel", "marvel", "level", "model", "tunnel", "shovel"]) {
    for (const ending of ["ed", "ing", "er", "ers"]) pairs.push([stem + ending, `${stem}l${ending}`]);
  }
  add("gray", "grey", ["", "s", "ed", "er", "ish", "ing"]);
  add("mold", "mould", ["", "s", "ed", "ing", "y"]);
  add("plow", "plough", ["", "s", "ed", "ing"]);
  pairs.push(["defense", "defence"], ["defenses", "defences"], ["offense", "offence"], ["offenses", "offences"],
    ["skeptic", "sceptic"], ["skeptical", "sceptical"], ["pajamas", "pyjamas"], ["jewelry", "jewellery"],
    ["marvelous", "marvellous"], ["artifact", "artefact"], ["artifacts", "artefacts"], ["ax", "axe"],
    ["toward", "towards"]);
  return pairs;
}
export const dialectPairs = spellingPairs();

/** Spellings that should be one or the other throughout, regardless of dialect. */
export const variantGroups = [["okay", "ok"], ["alright", "all right"]];
