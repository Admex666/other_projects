import { Card, Rank, Suit, getCardPower } from '../game/deck'
import { validatePlay } from '../game/rules'

export interface AcademyQuizChallenge {
    type: 'quiz'
    question: string
    options: string[]
    correctIndex: number
    explanation: string
}

export interface AcademyPlayChallenge {
    type: 'play_challenge'
    prompt: string
    hand: Card[]
    leadCard: Card | null
    trickCards: Card[]
    trumpSuit: Suit | null
    isNoTrump: boolean
    explanation: string
}

export type AcademyChallenge = AcademyQuizChallenge | AcademyPlayChallenge

export interface AcademyLesson {
    id: string
    order: number
    title: string
    summary: string
    content: string[]
    challenge: AcademyChallenge
}

function makeCard(suit: Suit, rank: Rank): Card {
    return {
        id: `${suit}_${rank}`,
        suit,
        rank,
        value: rank === 'asz' || rank === 'x' ? 10 : 0,
        basePowerLevel: getCardPower({ id: '', suit, rank, value: 0, basePowerLevel: 0 }, false),
    }
}

export const ACADEMY_LESSONS: AcademyLesson[] = [
    {
        id: 'card-power',
        order: 1,
        title: 'Adujáték vs. Színnélküli erősorrend',
        summary: 'A Tízes (X) különleges helye a magyar kártyában.',
        content: [
            'Az ulti 32 lapos magyar kártyával zajlik (VII, VIII, IX, X, Alsó, Felső, Király, Ász).',
            'Adujátékban a Tízes (X) közvetlenül az Ász után következik: VII < VIII < IX < Alsó < Felső < Király < X < Ász.',
            'Színnélküli játékban (Betli, Színnélküli Durchmars) viszont a Tízes visszakerül a IX és az Alsó közé: VII < VIII < IX < X < Alsó < Felső < Király < Ász!',
        ],
        challenge: {
            type: 'quiz',
            question: 'Melyik lap erősebb egy Színnélküli (pl. Betli) játékban?',
            options: [
                'A Tízes (X) erősebb, mint a Király',
                'A Király erősebb, mint a Tízes (X)',
                'A Tízes (X) és a Király egyenlő erejű',
            ],
            correctIndex: 1,
            explanation: 'Színnélküli játékban a Tízes (X) a IX és az Alsó között áll, így az Alsó, Felső és Király is üti.',
        },
    },
    {
        id: 'bidding-basics',
        order: 2,
        title: 'Önrablós licit és a 2 lapos talon',
        summary: 'Hogyan működik az osztás, a felvétel és a licitálás.',
        content: [
            'Az osztó 10-10 lapot ad mindhárom játékosnak, majd az osztótól jobbra ülő (elöl ülő) kap plusz 2 lapot — összesen 12 lapot.',
            'Az elöl ülő 2 lapot letesz a talonba (szigorúan képpel lefelé), majd mond egy vállalást (minimum Passz).',
            'A következő játékosok vagy passzolnak, vagy magasabb értékű vállalással felveszik a talont, átnézik a 12 lapot, és ismét 2 lapot letesznek.',
        ],
        challenge: {
            type: 'quiz',
            question: 'Hány lapot kap kezdetben az elöl ülő játékos, és hányat tesz le a talonba?',
            options: [
                '10 lapot kap, és 2-t húz később',
                '12 lapot kap, és 2 lapot tesz le a talonba',
                '11 lapot kap, és 1 lapot tesz le a talonba',
            ],
            correctIndex: 1,
            explanation: 'Az elöl ülő játékos 12 lappal kezd, ebből 2 lapot tesz le a talonba a licit elindítása előtt.',
        },
    },
    {
        id: 'follow-suit',
        order: 3,
        title: 'Színre szín szabály',
        summary: 'A hívott színt mindig követni kell, ha van belőle a kezedben.',
        content: [
            'Az ulti egyik legfontosabb alapszabálya: színre színt kötelező adni.',
            'Ha az ellenfél Pirosat hívott, és van Piros lapod, kizárólag Piros lapot tehetsz az ütésbe — akkor is, ha van egy erős adu Ászod.',
        ],
        challenge: {
            type: 'play_challenge',
            prompt: 'Az ellenfél Piros IX-et hívott (adu: Makk). Melyik lapot teheted le szabályosan?',
            hand: [
                makeCard('piros', 'viii'),
                makeCard('tok', 'asz'),
                makeCard('zold', 'kiraly'),
            ],
            leadCard: makeCard('piros', 'ix'),
            trickCards: [makeCard('piros', 'ix')],
            trumpSuit: 'makk',
            isNoTrump: false,
            explanation: 'Mivel van Piros lapod (Piros VIII), kötelező színre színt adni, nem dobhatsz el más színt.',
        },
    },
    {
        id: 'trump-rule',
        order: 4,
        title: 'Aduzás, ha nincs a hívott színből',
        summary: 'Ha kifogytál a hívott színből, de van adud, adut kell tenned.',
        content: [
            'Ha nincs a kezedben a hívott színből, de van adu lapod, kötelező adut tenni (aduzni).',
            'Csak akkor dobhatsz el tetszőleges harmadik színt, ha sem a hívott színből, sem az aduból nincs egyetlen lapod sem.',
        ],
        challenge: {
            type: 'play_challenge',
            prompt: 'Az ellenfél Piros IX-et hívott, és az adu a Makk. Nincs Pirosod. Melyik lap szabályos?',
            hand: [
                makeCard('makk', 'vii'),
                makeCard('tok', 'asz'),
                makeCard('zold', 'kiraly'),
            ],
            leadCard: makeCard('piros', 'ix'),
            trickCards: [makeCard('piros', 'ix')],
            trumpSuit: 'makk',
            isNoTrump: false,
            explanation: 'Nincs Piros lapod, de van Makk (adu) a kezedben, ezért kötelező a Makk VII-et tenned.',
        },
    },
    {
        id: 'overtrick',
        order: 5,
        title: 'Kötelező felülütés (íberelés)',
        summary: 'Ha tudod, köteles vagy felülírni a jelenlegi legerősebb lapot.',
        content: [
            'Az ultiban nemcsak színre színt kell adni, hanem felül is kell ütni (íberelni), ha van rá lehetőséged a kötelező színből.',
            'Ha például Piros IX-et hívtak, és van nálad Piros VII és Piros Király is, a Piros Királyt kell tenned.',
        ],
        challenge: {
            type: 'play_challenge',
            prompt: 'Az ellenfél Piros IX-et hívott (adu: Makk). Melyik lapot kötelező tenned?',
            hand: [
                makeCard('piros', 'vii'),
                makeCard('piros', 'kiraly'),
                makeCard('tok', 'asz'),
            ],
            leadCard: makeCard('piros', 'ix'),
            trickCards: [makeCard('piros', 'ix')],
            trumpSuit: 'makk',
            isNoTrump: false,
            explanation: 'Van Piros lapod, és a Piros Király erősebb a Piros IX-nél, ezért az íberelési szabály miatt kötelező a Királyt tenned.',
        },
    },
    {
        id: 'announcements',
        order: 6,
        title: 'Húsz (20) és Negyven (40) jelentés',
        summary: 'Király és Felső párral extra pontokat szerezhetsz az első hívás előtt.',
        content: [
            'Ha egy kézben van egy szín Királya és Felsője, az első hívás előtt bemondhatod: az adu színből ez 40-et, bármely más színből 20-at ér.',
            'A bemondott 20 és 40 hozzáadódik a csapat vagy a felvevő pontszámához (a 100 eléréséhez is beleszámít!).',
        ],
        challenge: {
            type: 'quiz',
            question: 'Mennyit ér az adu színű Király + Felső pár bemondása?',
            options: ['20 pontot', '40 pontot', '100 pontot'],
            correctIndex: 1,
            explanation: 'Az adu színű Király és Felső párja 40-et ér (minden más színű pár 20-at).',
        },
    },
    {
        id: 'ulti-rule',
        order: 7,
        title: 'Az adu hetes és az utolsó ütés (Ulti)',
        summary: 'A játék névadója: az adu VII-essel kell elvinni a 10. ütést.',
        content: [
            'Az Ulti vállalás akkor sikeres, ha a felvevő az adu VII-es lappal viszi el az utolsó (10.) ütést.',
            'Ha az ellenfelek megakadályozzák ebben (pl. korábban elviszik az adu VII-est, vagy az utolsó ütésben felülütik), az Ulti bukik, és ultimóbuktatási különdíj jár az ellenfeleknek!',
        ],
        challenge: {
            type: 'quiz',
            question: 'Mikor teljesül az Ulti vállalás?',
            options: [
                'Ha a felvevő az adu Ásszal viszi az első ütést',
                'Ha a felvevő az adu VII-essel viszi az utolsó (10.) ütést',
                'Ha a felvevő legalább 70 pontot gyűjt',
            ],
            correctIndex: 1,
            explanation: 'Az Ulti lényege, hogy az adu VII-es lappal kell megnyerni a legutolsó, 10. ütést.',
        },
    },
    {
        id: 'betli-durchmars',
        order: 8,
        title: 'Betli és Színnélküli Durchmars alapjai',
        summary: 'A két szélsőség: egyetlen ütést sem vinni, vagy mind a tízet.',
        content: [
            'A Betli színnélküli játék, ahol a felvevő célja, hogy egyetlen ütést se vigyen el.',
            'A Durchmars (főleg Színnélküli Durchmars) ennek az ellentéte: a felvevőnek mind a 10 ütést el kell vinnie.',
            'Ne feledd: mindkettőben a Színnélküli erősorrend érvényes, tehát a Tízes (X) a IX és az Alsó között van!',
        ],
        challenge: {
            type: 'quiz',
            question: 'Mi a célja a felvevőnek a Betli játékban?',
            options: [
                'Mind a 10 ütést elvinni',
                'Egyetlen ütést sem elvinni',
                'Legalább 40 pontot gyűjteni',
            ],
            correctIndex: 1,
            explanation: 'Betliben a felvevőnek 0 ütést szabad vinnie; ha akár egyetlen ütést is elvisz, a Betli azonnal bukik.',
        },
    },
]

export function validateAcademyChallenge(lesson: AcademyLesson, playedCard: Card) {
    if (lesson.challenge.type !== 'play_challenge') {
        return { isValid: false, error: 'Ez a lecke nem kártyaválasztós feladat.' }
    }
    const { hand, leadCard, trickCards, trumpSuit, isNoTrump } = lesson.challenge
    return validatePlay(playedCard, hand, leadCard, trickCards, trumpSuit, isNoTrump)
}
