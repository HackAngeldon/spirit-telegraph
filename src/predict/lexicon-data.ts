// Spirit Telegraph's own word list, written by hand for this project and released under the
// repository's MIT license. It is not copied or derived from any published frequency list: the
// bands are our own judgement of how often someone using a communicator is likely to need a word.
// No third-party word data is bundled (see THIRD_PARTY_NOTICES.md).
//
// Each band is a whitespace-separated list. Band 0 holds the words needed most often; every later
// band is needed less often. Order inside a band does not matter: ties break alphabetically.

export const WORD_BANDS: readonly string[] = [
  // Band 0: the words almost every message uses.
  `i you it is a the to and of in on for with that this what not no yes my me we he she they do
   can be are was have get go want need like help please more stop at all there here now how when
   where who why one some your our his her them us am been were has had did does don't can't i'm
   it's that's ok okay thank thanks just so but if or as up out about will would could should
   very too again done finish sorry`,

  // Band 1: everyday verbs, feelings, people, things and times.
  `know think see look come take make give tell say feel try let put keep find use work call ask
   show leave turn move sit stand walk talk play read write watch listen hear wait open close start
   eat drink sleep rest wash change wear bring hold love hope mean remember forget understand stay
   good bad big small little hot cold warm cool hungry thirsty tired sick fine well better worse
   happy sad angry scared sore wet dry clean dirty new old same different right wrong sure ready
   busy slow fast quiet loud nice great lovely awful
   time day night today tomorrow yesterday morning afternoon evening week minute hour later soon
   always never sometimes maybe really also much many lot bit something nothing everything someone
   anyone everyone thing things way back off over down next before after still already
   water food tea coffee milk juice bed chair room door window light tv phone home house bathroom
   toilet kitchen mom mum dad family friend doctor nurse pain hurt hurts hurting medicine
   hello hi bye goodbye where's what's let's i'll i've i'd you're isn't didn't won't
   doesn't wasn't aren't there's he's she's they're we're
   from by their which these those other into another each every own`,

  // Band 2: the body, comfort and care, meals, people and days.
  `head face eye eyes ear ears nose mouth teeth tongue lips throat neck shoulder shoulders arm arms
   elbow wrist hand hands finger fingers thumb chest stomach tummy belly hip hips leg legs knee
   knees ankle foot feet toe toes skin hair heart breath breathe breathing bottom bladder bowels
   lonely bored worried nervous calm comfortable uncomfortable frustrated upset excited proud
   confused dizzy sleepy awake itchy itch numb weak strong stiff cramp sweaty shaky
   nauseous thirst hunger afraid embarrassed grateful
   breakfast lunch dinner supper snack soup bread toast cereal porridge egg eggs cheese butter jam
   fruit apple banana orange grapes salad sandwich chicken fish rice pasta potato potatoes chips
   vegetables meat cake biscuit cookie chocolate ice cream yogurt sugar salt pepper sauce gravy
   straw cup mug glass bottle spoon fork knife plate bowl napkin
   blanket pillow sheet sheets pyjamas pajamas clothes shirt socks shoes slippers coat jumper
   sweater cardigan trousers pants glasses hearing dentures wheelchair walker frame cushion tissue
   tissues towel soap shower bath shave comb brush toothbrush toothpaste lotion lip balm
   tablet tablets pill pills injection drip tube oxygen mask suction bandage dressing temperature
   fever blood pressure appointment hospital ward bedpan commode catheter physio therapist carer
   caregiver ambulance emergency
   lift lie roll push pull press touch scratch rub cover uncover raise lower adjust fix hurry
   swallow cough sneeze spit wipe pee poo vomit lean
   monday tuesday wednesday thursday friday saturday sunday weekend month year birthday christmas
   holiday tonight noon midnight early late o'clock
   wife husband son daughter brother sister baby child children kids grandma grandpa nan grandad
   grandson granddaughter aunt uncle cousin partner neighbour neighbor visitor visitors nobody
   two three four five six seven eight nine ten first second last few several half whole both
   either neither enough less most`,

  // Band 3: the wider world: activities, places, objects, weather, colours and words.
  `music radio song songs news book books newspaper magazine game games film movie programme
   program channel volume remote computer laptop email message text photo photos picture pictures
   video letter card cards pen paper list question answer problem idea reason story
   joke secret surprise plan plans rule rules
   outside inside garden park shop shops shopping church car bus taxi train station street road
   town city beach sea river hill country world place places school office job
   weather sunny sun rain raining windy wind snow snowing cloudy foggy storm summer winter spring
   autumn fall
   red blue green yellow black white pink purple brown grey gray
   money cash bag wallet purse keys key clock calendar diary bill bills post parcel
   wish wonder decide choose prefer agree disagree worry miss visit meet laugh cry smile kiss hug
   pray dream believe learn teach practise practice remind explain repeat spell guess mind matter
   happen happened finished started stopped wanted needed liked loved asked told said
   went came gone got took made gave saw heard felt thought knew called tried used worked left
   moved sat stood walked talked played wrote watched listened waited opened closed ate
   drank slept rested washed changed wore brought held hoped meant remembered forgot understood
   dog dogs cat cats bird birds pet pets flower flowers tree trees grass
   excuse pardon welcome congratulations cheers bless
   fan heater heating air curtains blinds lamp lights switch plug charger battery
   button bell alarm buzzer
   higher louder quieter softer harder slower faster closer further
   top middle side front behind under above between near far away around through across
   because until while since though although unless whether
   anything somewhere anywhere everywhere nowhere whenever whatever whoever however
   true false real fun funny silly serious important special favourite favorite boring interesting
   beautiful pretty ugly strange weird normal usual easy hard difficult simple
   possible impossible safe dangerous free full empty heavy long short tall
   high low deep thin thick soft rough smooth sharp sweet sour bitter salty spicy fresh
   knit knitting sing singing dance dancing draw drawing paint painting cook cooking bake baking
   swim swimming cycling football cricket tennis golf rugby chess puzzle puzzles crossword quiz
   gardening fishing sofa couch table desk shelf cupboard drawer floor wall ceiling stairs garage
   roof carpet mirror sink tap bin rubbish tomato onion carrot carrots peas beans pie pizza burger
   noodles curry steak bacon sausage ham beef pork lamb honey lemon lemonade wine beer whisky
   smoothie custard jelly pudding dessert crisps nuts flu infection rash bruise cut wound swelling
   headache earache toothache backache heartburn constipated diarrhoea diarrhea allergic allergy
   asthma inhaler insulin diabetes nausea exercise stretch massage man woman men women boy girl
   people person lady gentleman priest vicar minister chaplain teacher friends boss staff team
   borrow lend share sell send buy pay carry fold pour fill check count sign type print save delete
   search join win lose lost found broke broken fixed spill spilled drop dropped fell slip past
   future moment ago yet once twice daily weekly whose whom myself yourself himself herself
   ourselves themselves itself mine yours ours theirs
   such onto without within against along during toward towards beside eleven
   twelve twenty thirty forty fifty hundred thousand million zero name address number age life
   peace god prayer luck chance choice truth mistake trouble present gift party wedding funeral
   anniversary`,
] as const;

/**
 * Augmentative and alternative communication (AAC) core words, written by us. They rank just above
 * band 0 so they are always easy to reach, whatever band they also appear in.
 */
export const AAC_CORE = `i i'm you my want need help stop more pain water yes no please thank hurt
  cold hot tired toilet drink eat food bed sleep turn move up down left right open close again
  finish done wait not like don't good bad sick nurse doctor medicine call mum mom dad home itchy
  breathe uncomfortable blanket pillow light tv music sorry love okay`;

/** Phrase starters offered on an empty partial word before the user has any history. */
export const DEFAULT_STARTERS: readonly string[] = [
  'i',
  'yes',
  'no',
  'please',
  'can',
  'what',
  'my',
  "i'm",
  'thank',
  'help',
  'where',
  'how',
  "don't",
  'is',
  'when',
  'stop',
  'wait',
  'not',
];
