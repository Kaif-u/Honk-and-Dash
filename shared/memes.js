/*
 * HONK & DASH — the meme list.
 *
 * Trends change every month. This is the ONLY file you need to edit to keep the game fresh:
 * change the words between the 'quotes', keep the commas, save. No other code has to change.
 *
 *  - Short is best. Long text is shrunk to fit, so keep trucks, signs and plates under about 14 letters.
 *  - Words and jokes only: no brand names, no real people, no characters or songs that belong to someone else.
 *  - Any list can be longer or shorter than it is now.
 */
(function (root, factory) {
  const m = factory();
  if (typeof module === 'object' && module.exports) module.exports = m;
  else root.HD_MEMES = m;
})(typeof self !== 'undefined' ? self : this, function () {
  return {
    // Painted on the sides of some trucks (the first 10 are used; the other trucks stay plain)
    trucks: ['LOCK IN', '6 7', 'NO CAP', 'HONKMAXXING', '+1000 AURA', 'HUSS HUSS', 'SKILL ISSUE', 'WE ARE COOKED', 'BRUH', 'TOUCH GRASS'],

    // Held up by the crowd. '6' and '7' stand next to each other on purpose.
    signs: ['6', '7', 'LOCK IN', 'HUSS!', 'W DRIVER', 'HI MUM', 'NO CAP', '+AURA', 'COOKED?', 'GO GO GO', 'SLAY', 'BRUH', '2027 IS MY YEAR', 'LET THEM COOK', 'ONE OF US', '10/10'],

    // Number plates
    plates: ['HONK 67', 'AURA 99', 'LOCK 1N', 'RIZZ 1', 'NO CAP', 'HUSS 1', 'BRUH', 'SLAY 2', 'C00KED', '67 67 67', 'YEET 3', 'L8 AGAIN', 'DELULU', 'W W W', 'GR4SS', 'SUS 5'],

    // Bumper stickers on the back of cars
    stickers: ['HONK IF COOKED', 'AURA ON BOARD', 'I BRAKE FOR DUCKS', 'MY OTHER CAR IS A BUS', 'POWERED BY SNACKS', 'NO THOUGHTS', 'THIS IS FINE-ISH', 'STUDENT: FOREVER', 'DO NOT PERCEIVE ME', 'CRASH OUT CLUB', 'LATE BUT ICONIC', 'IT WORKS I SWEAR', 'MID BUT MINE', 'NPC ON BOARD', 'HUSS MOBILE', 'ASK ABOUT MY CONE'],

    // Painted on the road and the pavement
    road: ['LOCK IN', '6 7', 'HUSS ZONE', 'NO CAP ZONE', 'SLOW (LOL)'],
    island: 'TOUCH GRASS',        // written on the safe island

    // Big billboards: [headline, small print, picture]. Pictures: monkey, penguin, hands, cone, gym, duck, grass, party
    billboards: [
      ['HE JUST NEEDS A HUG', 'adopt a plushie today', 'monkey'],
      ['ONE MORE LANE', 'he said, and kept walking', 'penguin'],
      ['6 7', 'nobody knows. everybody does it.', 'hands'],
      ['UNLIMITED AURA', 'stand still. look orange.', 'cone'],
      ['HUSS HUSS HUSS', 'the gym for running late', 'gym'],
      ['LOCK IN', 'headphones on, brain off', 'duck'],
      ['TOUCH GRASS', 'now in the middle of the road', 'grass'],
      ['2027 IS MY YEAR', 'said everyone, again', 'party'],
    ],

    // Shop names in the town
    shops: ['RIZZ PIZZA', 'AURA SALON', 'COOKED CAFE', 'NO CAP HATS', 'HUSS GYM', 'DELULU TRAVEL', '67 MINUTE MART', 'BRUH BURGERS'],

    // Scrolling signs over the tunnels
    tunnels: ['YOU GOT THIS (MAYBE)', 'DO NOT CRASH OUT', 'AURA CHECK AHEAD', 'LOCK IN OR LOCK UP', 'EXPECT HUSS', '67 CARS PER HOUR'],

    // ---- words that pop up while you play ----
    crash: ['CRASHED OUT!', 'COOKED!', 'BRUH!', '-1000 AURA', 'SKILL ISSUE!', 'BONK!', 'OOF!', 'IT\'S SO OVER', 'FLATTENED!', 'ZONK!'],
    near: ['SWEET!', '+100 AURA', 'LOCKED IN!', 'HUSS!', 'AURA FARMING!', 'NO CAP!', 'BUILT DIFFERENT!', 'MAIN CHARACTER!', 'UNREAL!', 'MAX AURA!'], // one step per combo: 1st near miss, 2nd, …
    ghost: ['GHOSTED!', 'TOO SLOW!', 'TOO MUCH AURA'],
    dash: ['HUSS!', 'HUSS HUSS!', 'HUSS HUSS HUSS!'],
    island_reached: 'GRASS TOUCHED!',
    finish: ['BIG W!', 'WE\'RE SO BACK!', 'THEY COOKED!'],
    timeUp: 'TIME\'S UP. WE\'RE COOKED! ⏰',
    clear: 'LEVEL CLEAR! WE\'RE SO BACK 🎉',

    // One of these is shown on every level card
    tips: ['Lock in.', 'Do it for the aura.', 'Huss huss huss.', 'New level, same delulu.', 'Nobody will remember the crash. We will.', 'Touch grass: it is literally the safe zone.', 'Main character energy only.', '2027 is your year. Probably.'],

    // The line under the score at the end. {n} becomes the number.
    results: {
      noCrash: ['Zero crashes. Unlimited aura.', 'Not a single crash out. Who are you?'],
      few: ['{n} crashes. Still giving main character.', 'Only crashed out {n} times. Growth.'],
      many: ['{n} crashes. We were so cooked.', 'Crashed out {n} times. Iconic, honestly.'],
      early: ['Lock in and go again.', 'That was the warm-up. Trust.'],
    },
  };
});
