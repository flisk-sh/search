// What a search is about, as one word of a fixed list, or nothing (docs/adr/0004, flisk-sh/trends ADR 0007). Only that word leaves
// this file, in `data-flisk-topic` on the results page. The query is not stored, logged or sent for it, and a query that matches
// nothing leaves no trace. Whole words only and no model, so it can be read and tested.

// A word belongs to one topic. Analytics has the same ids in its src/topics.js and drops every other.
const WORDS = {
  ai: 'chatgpt openai anthropic llm llms chatbot midjourney copilot mistral ollama нейромережа нейросеть нейросети yapayzeka',
  animals: 'animal animals dog dogs cat cats bird birds horse horses fish whale whales dinosaur dinosaurs insect insects elephant lion tiger wolf bear tiere hund hunde katze katzen vogel vögel pferd animaux chien chiens oiseau oiseaux animales perro perros gato gatos pájaro animali cane cani gatto gatti uccello animais cachorro zwierzęta psy kot koty ptak тварини собака собаки кіт коти птах животные кошка кошки птица živali pes mačka ptič dieren hond kat hayvan köpek kedi kuş حيوان كلب قطة जानवर कुत्ता बिल्ली',
  art: 'painting paintings painter sculpture gallery museum museums drawing watercolor gemälde malerei zeichnen peinture dessin pintura escultura pittura scultura malarstwo rysunek живопис малюнок живопись рисунок slikarstvo schilderij resim لوحة चित्रकला',
  books: 'book books novel novels poem poems poetry author ebook buch bücher gedicht livre livres poème libro libros poema libri livro livros książka książki wiersz книга книги роман вірш стих knjiga knjige pesem boek boeken kitap şiir كتاب कविता किताब पुस्तक',
  buildings: 'architecture architect skyscraper bridge bridges castle castles cathedral architektur schloss brücke architecte château pont arquitectura castillo puente architettura castello ponte zamek architektura архітектура замок міст архитектура arhitektura kasteel brug mimari kale köprü عمارة قلعة वास्तुकला किला',
  cars: 'car cars motorcycle tesla bmw toyota audi porsche ferrari tyre tyres tires auto autos motorrad voiture voitures moto coche coches carro macchina samochód samochody автомобіль авто машина автомобиль avtomobil avto araba سيارة कार गाड़ी',
  computers: 'computer computers laptop software programming programmer python javascript typescript linux windows macos github docker kubernetes database css html rust golang programmieren programmierung ordinateur logiciel programmation ordenador programación programmazione computador programação programowanie komputer комп програмування компютер программирование компьютер računalnik programiranje programmeren bilgisayar yazılım حاسوب برمجة कंप्यूटर प्रोग्रामिंग',
  films: 'film films movie movies cinema actor trailer netflix documentary filme kino schauspieler película películas pelicula cine filmy serial фільм фільми кіно фильм фильмы кино filmi dizi فيلم أفلام फिल्म',
  food: 'recipe recipes cooking cook bake baking bread cake pasta pizza soup salad dinner breakfast rezept rezepte kochen backen kuchen brot recette recettes cuisine gâteau receta recetas cocina tarta ricetta ricette cucina torta receita receitas bolo przepis przepisy ciasto рецепт рецепти рецепты борщ торт recept recepti kuhanje torta recepten koken taart tarif tarifi yemek وصفة طبخ रेसिपी खाना',
  games: 'game games gaming minecraft fortnite chess puzzle puzzles nintendo playstation xbox steam spiel spiele schach jeu jeux échecs juego juegos ajedrez gioco giochi scacchi jogo jogos xadrez gra gry szachy гра ігри шахи игра игры шахматы igra igre šah spel spelletjes schaken oyun satranç لعبة ألعاب खेल शतरंज',
  history: 'history historical medieval ancient empire pharaoh viking vikings geschichte mittelalter antike histoire médiéval historia medieval storia medioevo história historia średniowiecze історія середньовіччя история средневековье zgodovina geschiedenis tarih تاريخ इतिहास',
  machines: 'robot robots engine engines machine machines train trains airplane airplanes aircraft roboter motor maschine flugzeug zug avion avión aereo avião samolot pociąg літак поїзд самолёт поезд letalo vlak vliegtuig trein uçak tren روبوت طائرة रोबोट विमान',
  maths: 'math maths mathematics algebra geometry calculus equation theorem mathe mathematik geometrie mathématiques matemáticas geometría matematica matemática matematyka математика геометрія геометрия matematika wiskunde matematik رياضيات गणित',
  music: 'music song songs lyrics guitar piano album concert musik lieder gitarre klavier musique chanson guitare música canción guitarra musica canzone chitarra muzyka piosenka gitara музика пісня гітара музыка песня гитара glasba kitara muziek liedje müzik şarkı gitar موسيقى أغنية संगीत गाना',
  nature: 'nature forest forests mountain mountains river rivers volcano waterfall natur wald berg berge fluss forêt montagne rivière naturaleza bosque montaña río natura foresta montagna fiume natureza floresta montanha przyroda góry rzeka природа ліс гори річка лес горы река narava gozd gora reka natuur doğa orman dağ nehir طبيعة غابة जंगल पहाड़',
  plants: 'plant plants flower flowers tree trees garden gardening rose roses pflanze pflanzen blume blumen baum garten plante plantes fleur fleurs jardin planta plantas flor flores jardín pianta piante fiore fiori giardino jardim roślina kwiat kwiaty ogród рослини квіти сад растения цветы rastline rože vrt bloem bloemen tuin bitki çiçek نبات زهور पौधा फूल',
  science: 'science physics chemistry biology quantum atom atoms molecule experiment wissenschaft physik chemie biologie physique chimie ciencia física química biología scienza fisica chimica ciência nauka fizyka chemia наука фізика хімія біологія физика химия znanost fizika kemija wetenschap natuurkunde scheikunde bilim fizik kimya علم فيزياء कीमिया विज्ञान भौतिकी',
  sea: 'ocean oceans sea seas coral reef diving shark sharks submarine ozean hai mer océan requin mar océano tiburón mare oceano squalo tubarão morze ocean море океан акула morje zee deniz okyanus بحر محيط समुद्र महासागर',
  space: 'planet planets galaxy galaxies nasa telescope moon jupiter saturn astronaut astronomy asteroid comet spacecraft rocket weltraum mond planeten rakete sterne espace lune planète fusée espacio luna planeta cohete spazio razzo espaço lua foguete kosmos księżyc космос місяць планета ракета луна vesolje luna ruimte maan uzay gezegen فضاء قمر अंतरिक्ष चंद्रमा ग्रह',
  sport: 'football soccer basketball tennis cycling marathon olympics formula1 f1 nba nfl sport sports fußball radfahren vélo fútbol baloncesto ciclismo calcio futebol piłka футбол баскетбол теніс теннис nogomet košarka voetbal futbol basketbol كرة رياضة फुटबॉल क्रिकेट cricket',
  travel: 'travel trip vacation holiday flights flight hotel hotels itinerary camping reise reisen urlaub flug voyage vacances viaje viajes vacaciones vuelo viaggio vacanze volo viagem férias podróż wakacje подорож відпустка путешествие отпуск potovanje dopust počitnice reizen vakantie seyahat tatil otel سفر رحلة فندق यात्रा होटल',
  weather: 'weather forecast rain snow storm temperature wetter regen schnee météo pluie neige tiempo lluvia nieve meteo pioggia chuva pogoda deszcz śnieg погода дощ сніг дождь снег vreme dež sneg weer sneeuw hava yağmur kar طقس مطر मौसम बारिश',
};
// A word that begins with one of these means: say nothing. One of three letters or fewer has to be the whole word, and so has one with a $ ("war" and "wars", not "Warsaw").
// It is broad on purpose: a wrong "nothing" costs one count.
// English, German, French, Spanish, Italian, Portuguese, Polish, Ukrainian, Russian, Slovenian, Dutch, Turkish, Arabic, Hindi.
const HOLD = `health medic disease illness cancer tumor tumour diabet depress anxi suicid abort pregnan hiv aids therap symptom diagnos doctor hospital clinic pharma drug addict alcohol mental autis adhd dement alzheim surg vaccin virus infect painful painkill dead death died dying
 krank krebs arzt ärzt gesund schwanger maladie santé médec enceinte grossesse enferm salud embaraz malatt salute gravidanz doença saúde grávid chorob zdrow ciąż хвороб здоров вагітн рак болезн беремен депрес тревож психоз депресс bolez zdrav noseč ziekte gezond zwanger hastal sağlık hamile سرطان مرض حامل कैंसर बीमारी गर्भ
 relig church mosque synagog islam muslim christ jesus bibl quran koran jewish judai hindu buddh atheis kirche glaube église iglesia chiesa igreja kości церк ісус ислам бог cerk kerk cami دين مسجد كنيسة धर्म मंदिर
 politic elect president parliament democrat republican trump biden putin zelensk nazi fascis communis war wars$ warfare krieg guerre guerra wojn війн войн vojn oorlog savaş military army weapon gun guns politik wahl élection eleccion elezion wybor вибор выбор volit حرب انتخاب युद्ध चुनाव
 sex sexual sexy porn nude naked erot escort hentai fetish nackt sexe sexo sesso seks секс порн سكس إباح सेक्स पोर्न gay lesb transg transsex queer lgbt homosex
 kill murder rape terror tortur abuse violen massacr genocid bomb mord töt meurtr tuer asesin matar omicid uccid zabij вбив убий umor moord öldür قتل हत्या racis racist hate slur nazi
 casino gambl betting poker lottery debt bankrupt loan divorc lawyer arrest prison crime police immigra asylum refugee visa salary schuld dette deuda debit dług борг долг dolg`.split(/\s+/).filter(Boolean);
const isHeld = (word) => HOLD.some((h) => (h.length > 3 && !h.endsWith('$') ? word.startsWith(h) : word === h.replace('$', '')));
const TOPIC_OF = new Map();
// A word that two topics claim is in neither: nobody can say which one was meant.
for (const [topic, words] of Object.entries(WORDS)) for (const w of words.split(' ')) TOPIC_OF.set(w, TOPIC_OF.has(w) && TOPIC_OF.get(w) !== topic ? null : topic);
export const TOPICS = Object.keys(WORDS);

/** "space", or '' for nothing. */
export function topicOf(q) {
  const text = String(q ?? '').normalize('NFC').toLowerCase();
  // An address, a number, a handle, or a long text can be about somebody.
  if (text.length > 100 || /[@/\\]|\d{4,}|\.\p{L}{2,}/u.test(text)) return '';
  const words = text.match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];
  if (words.length > 10 || words.some(isHeld)) return '';
  const hits = new Map();
  for (const w of new Set(words)) { const t = TOPIC_OF.get(w); if (t) hits.set(t, (hits.get(t) ?? 0) + 1); }
  const [first, second] = [...hits].sort((a, b) => b[1] - a[1]);
  return first && first[1] !== second?.[1] ? first[0] : '';
}
