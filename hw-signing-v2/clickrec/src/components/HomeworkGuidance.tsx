/**
 * The standing guidance shown in the "Your recordings for this homework"
 * panel: how the homework folder works, how to move it to another
 * computer, and what clicker markers do. Kept as its own component so the
 * rendered text can be tested directly (see homeworkGuidance.test.ts).
 * Every character here is written as the character itself: an escape
 * sequence typed into JSX text is shown to the student literally.
 */
export default function HomeworkGuidance() {
  return (
    <>
      <p className="text-sm opacity-80">
        Make one folder for each homework — for example, a folder named “CHE 234 —
        Homework 2” — and keep every recording for that homework in it. Your cuts, the
        order of your recordings, and your markers are saved in that folder automatically as
        you work. (The two files named project.json and project.backup.json hold your
        cuts, markers and the order of your recordings — do not delete or rename them; you
        never need to open them.)
        To move to another computer: when you are not recording, copy the whole
        folder — every file in it, including project.json and project.backup.json — onto
        your USB stick, then copy it from the stick onto the other computer and work on that
        copy, not on the stick. On that computer, open this app in Chrome and choose the
        copied folder; it opens with your recordings and your edits in it. When you finish
        there, copy the whole folder back the same way — onto the stick, then from the stick
        onto the first computer, over the older copy there — before you leave, so the copy
        you keep has everything. If the computer asks whether to replace the files that are
        already there, choose Replace. Only the finished video
        you export goes to your teacher; keep the folder afterwards, so you can add a
        recording or make changes later. The copy to keep is the complete one — the
        one you copied back, with your last recording and your newest finished video in
        it. When you come back another day, choose the same folder again and everything
        opens as you left it. If you export again, the new finished video gets the next
        number; the earlier finished video is kept.
      </p>
      <p className="text-sm opacity-80">
        While you record, the app listens for the clicker and places a marker at each
        click.
        In the editor, each of those markers cuts out 1 second before the click and 1
        second after it, 2 seconds in total, so
        the click does not appear in your finished video; deleting a marker in the editor
        puts that part back, click and all.
      </p>
    </>
  );
}
