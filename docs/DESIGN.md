# How Nihonic looks

Built with the rules of UI/UX Pro Max (`uipro-cli` 2.2.3), presets *Swiss Modernism 2.0* and *Inclusive Design*. Its automatic
choice for education, indigo with Comic Neue from Google Fonts, was left out: the specification asks for black and white, and
fonts from elsewhere cost time and privacy.

**Black on white, and one red.** Red means two things only: the round button for the voice, and the teacher's red pen, which
corrects your own sentence right below it. Because colour alone says nothing to some people, corrections also have a pen.

| | Light | Dark | |
| --- | --- | --- | --- |
| Ink on paper | `#000` on `#fff` | `#fff` on `#000` | 21 : 1 |
| Red pen | `#a8001f` | `#ff8a9b` | 7.8 and 9.4 : 1 |
| Button, with a white sign | `#d7002a` | `#d7002a` | 5.4 : 1 |

**Type.** The fonts of the system. Japanese is set in textbook shapes where the system has them (YuKyokasho, UD Digi Kyokasho),
because they show how a character is written by hand. Answers are the largest thing on the page, with room for readings.

**Rules**, checked by `web/smoke.ts` where a machine can:

- **Small.** One line on top, one line below, and everything else is the conversation. Explanations wait behind a tiny "?".
- Everything that can be pressed is at least 44 px high and wide; the small tools under an answer look smaller, but react that far.
- Never a sideways scroll from 320 to 1440 px, in none of the 12 languages.
- Every error says what to do next. A wait of more than six seconds says why.
- Icons from one set (Lucide). No emoji as icons.
- Movement answers a person or shows that something goes on, and stops with "reduce motion".
