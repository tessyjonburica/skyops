import type { RoleTone } from './demo-roles';

/** What a page is for, in words for someone who has never worked at an airline. */
export interface Guide {
  tone: RoleTone;
  /** One sentence that is always visible. */
  summary: string;
  /** Things to do here, in order. */
  steps: Array<{ title: string; text: string }>;
  /** Terms that appear on the page. */
  words: Array<{ term: string; meaning: string }>;
}

const LOCAL_AND_UTC = {
  term: '14:35 LT · 13:35Z',
  meaning: 'The same moment twice: local time, then UTC, the one clock every airline shares.',
};
const LEGAL = {
  term: 'Legal, warning, illegal',
  meaning:
    'Whether a crew member may work the flight under the rest and duty limits. A warning is close to a limit.',
};

export const GUIDES = {
  search: {
    tone: 'passenger',
    summary: 'Book a seat on SkyOps Air. No real money is taken, and any name will do.',
    steps: [
      {
        title: 'Choose a flight',
        text: 'Pick two cities and a day, then press Select on a flight.',
      },
      { title: 'Hold a seat', text: 'It is yours for 10 minutes. Nobody else can take it.' },
      { title: 'Add a name', text: 'You get a six-letter booking reference.' },
      { title: 'Pay with a test card', text: 'Then check in and open your boarding pass.' },
    ],
    words: [],
  },
  agent: {
    tone: 'agent',
    summary: 'You work the airline’s help desk: open a customer’s booking and sort it out.',
    steps: [
      {
        title: 'Find the booking',
        text: 'Type its reference and last name. Bookings made in this browser are listed for you.',
      },
      { title: 'Change it', text: 'Move it to another flight, cancel it, or check it in.' },
      { title: 'See the cost', text: 'Fees and refunds follow the rules of the ticket.' },
    ],
    words: [
      {
        term: 'Booking reference',
        meaning: 'The six letters and numbers that identify a trip, such as K7XQ2M.',
      },
      {
        term: 'Fare rules',
        meaning: 'What a ticket allows: the bags, the fee to change it, and what is refunded.',
      },
    ],
  },
  ops: {
    tone: 'ops',
    summary: 'You run the airline today. This page shows every flight and what needs attention.',
    steps: [
      {
        title: 'Read the figures',
        text: 'They say how the day is going: flights on time, delays, passengers affected.',
      },
      {
        title: 'Open a flight',
        text: 'Select one on the board or the map to see its gate, aircraft and crew.',
      },
      {
        title: 'Change something',
        text: 'Delay or cancel it, then open Recovery to see the plan that fixes it.',
      },
    ],
    words: [
      LOCAL_AND_UTC,
      { term: 'SKO100', meaning: 'A flight number. SKO is SkyOps Air.' },
      { term: '5N-SKC', meaning: 'One aircraft’s registration, like a car’s number plate.' },
      { term: 'SIM', meaning: 'A position worked out from the timetable, not from radar.' },
      LEGAL,
    ],
  },
  gates: {
    tone: 'ops',
    summary: 'Which aircraft parks at which gate, and when. Each row is one gate.',
    steps: [
      { title: 'Read across', text: 'Time runs left to right. The orange line is now.' },
      { title: 'Look for red', text: 'A red outline means two flights need the same gate.' },
      { title: 'Let SkyOps plan it', text: 'Auto-assign gives every flight a gate that fits.' },
    ],
    words: [
      {
        term: 'Narrow-body, wide-body',
        meaning: 'One aisle or two. A wide-body aircraft needs a bigger gate.',
      },
      LOCAL_AND_UTC,
    ],
  },
  turnarounds: {
    tone: 'ops',
    summary: 'Each aircraft’s day: its flights, and the work done on the ground between them.',
    steps: [
      {
        title: 'Pick an aircraft',
        text: 'Each row is one aircraft. Its flights are the thick bars.',
      },
      {
        title: 'See the ground work',
        text: 'The thin bars are passengers off, cleaning, catering, fuel, passengers on.',
      },
      {
        title: 'Spot a late one',
        text: 'If a flight lands late, there is less time to get the next one ready.',
      },
    ],
    words: [
      {
        term: 'Turnaround',
        meaning: 'Getting an aircraft ready to leave again after it lands.',
      },
      {
        term: 'Short turnaround',
        meaning: 'Less time on the ground than the work needs, so the next flight may be late.',
      },
      LOCAL_AND_UTC,
    ],
  },
  recovery: {
    tone: 'ops',
    summary: 'When a flight is cancelled or badly delayed, the plan to fix the day appears here.',
    steps: [
      {
        title: 'Break the day',
        text: 'Run the bad day cancels one flight and delays another by five hours.',
      },
      { title: 'Read the plan', text: 'SkyOps finds new crew, new flights and new gates.' },
      { title: 'Approve it', text: 'Everything changes in one step, and you can undo it.' },
    ],
    words: [],
  },
  plan: {
    tone: 'ops',
    summary: 'One plan for everyone the disruption touched. Nothing changes until you approve it.',
    steps: [
      { title: 'Crew', text: 'Who can no longer work, why, and who takes over.' },
      { title: 'Passengers', text: 'Who gets a new flight, with those who need most help first.' },
      {
        title: 'Gates',
        text: 'Which gates are freed or swapped. Untick anything you disagree with.',
      },
    ],
    words: [
      { term: 'Standby', meaning: 'Crew kept free that day, ready to step in.' },
      {
        term: 'Needs a decision',
        meaning: 'SkyOps found no good answer, so a person has to choose.',
      },
      {
        term: 'Tight connection',
        meaning: 'The passenger has another flight to catch soon after this one.',
      },
      { term: 'Roll back', meaning: 'Undo the whole plan and put everything back as it was.' },
      LEGAL,
      LOCAL_AND_UTC,
    ],
  },
  crew: {
    tone: 'crew',
    summary: 'Who flies what this week, and whether the rest rules allow it.',
    steps: [
      { title: 'Look for amber and red', text: 'Those duties are near a limit, or over it.' },
      {
        title: 'Select a duty',
        text: 'You see the exact rule, the numbers, and what would fix it.',
      },
      {
        title: 'Try a delay',
        text: 'Ask “What if delayed?” to see when a tired pilot has to stop.',
      },
    ],
    words: [
      LEGAL,
      { term: 'Pairing', meaning: 'A set of flights one crew works together, from base and back.' },
      { term: 'Standby (SBY)', meaning: 'At home but on call, in case someone is needed.' },
      { term: 'CPT, FO, PUR, CC', meaning: 'Captain, first officer, purser, cabin crew.' },
      {
        term: 'FAA Part 117',
        meaning: 'The US rules on how long pilots may work and must rest. Simplified here.',
      },
      LOCAL_AND_UTC,
    ],
  },
  admin: {
    tone: 'admin',
    summary: 'The controls behind the demo: what time it is, and a fresh start for everyone.',
    steps: [
      {
        title: 'Move the clock',
        text: 'Press the clock at the top to jump to another time or speed the day up.',
      },
      {
        title: 'Start again',
        text: 'Reset the demo to clear bookings and put flights back to plan.',
      },
    ],
    words: [],
  },
} as const satisfies Record<string, Guide>;

export type GuideName = keyof typeof GUIDES;
