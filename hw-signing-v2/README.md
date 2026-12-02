# Second Take — Video Homework with Critique and Resubmission, Signed and Audited

Second Take is a video-homework system for courses where students explain what they have learned out loud rather than turning in written solutions alone. Students record themselves walking through a problem, upload the video as an unlisted YouTube link so the instructor can confirm they are explaining the material rather than reading from a script, and receive structured feedback on their spoken explanation before submitting to Canvas. If the first attempt misses key steps or contains errors, the student can revise their explanation and record a second take.

Every graded submission is sealed with a tamper-evident digital receipt and checked by an audit tool on the instructor's computer. Students do not need to install software to submit, and the grading server never receives a student's name, Canvas ID, video, or audio recording.

---

## How It Works for Students

1. **Record and upload your explanation.** Record yourself explaining the assigned problem and upload the video to YouTube as an **unlisted** video (visible only to people with the link).


2. **Transcribe in your browser.** Open the assignment link in the submission web app and load your recording along with the YouTube link. Speech-to-text transcription runs entirely on your own computer inside the browser—your audio file is never uploaded to the grading server. A built-in chemical engineering terminology corrector automatically fixes technical terms and common sound-alike errors as the transcript is produced.


3. **Remove identifying details.** Before submitting, you can list your name or any other identifying words to scrub from the transcript. That removal list stays only in your browser and is never sent to the server.


4. **Submit anonymously for feedback.** When you submit, the web app sends only the scrubbed transcript, an acoustic fingerprint of the audio (a compact mathematical summary, not the audio itself), and verification data. The app generates a 24-character retrieval code so only you can view the result.


5. **Review your critique—and take a second pass if needed.** An automated grader evaluates your transcript against the instructor's grading guide and scores it on two 5-point scales: **completeness** (0–5) and **accuracy** (0–5), accompanied by a written critique. If you want to improve your explanation, you can record a new take and submit again. To prevent trivial re-uploads, the web app requires a new submission to add at least 8 new words compared to a previous attempt on the same assignment.


6. **Turn in the signed package on Canvas.** When you are satisfied with your attempt, the web app bundles your transcript, critique, scores, audio fingerprint, and digital receipt into a single ZIP file (`submission.html` and `submission-fingerprint.bin`). You upload that ZIP file to Canvas along with your unlisted YouTube link.



---

## How It Works for Faculty

### Controlled, Pre-Tested Grading

Before an assignment opens to students, the instructor builds a frozen **assignment package** containing the problem statement, approved lecture transcript excerpts, scope limits, and grading rules. A package cannot open to students until it passes a trial grading run: the trial must score 5/5 on both completeness and accuracy, or the instructor must record an explicit override reason. Once opened, the package content is locked by a checksum so every student is graded against the exact same standard.

### Tamper-Evident Receipts and Local Auditing

When the grader posts scores and a critique, the grading server issues a signed digital receipt locking together the scores, critique, transcript, assignment package, and audio fingerprint.

To grade and verify submissions, the instructor runs a standalone **audit app** on their own Windows PC. The Canvas access token stays strictly on that computer. The audit app downloads the submitted ZIP files from Canvas and runs three checks:

* **Integrity check:** Recomputes the checksums of the transcript, critique, and audio fingerprint inside the ZIP file and verifies the digital receipt against the displayed scores. If a file was altered after grading—even by a single character or grade digit—the check fails.
* **Prompt-injection flag check:** If the automated grader detected an attempt to manipulate its instructions inside a transcript, the audit app surfaces that flag and withholds any pre-filled suggested grade for instructor review.
* **Acoustic cross-check:** Compares the audio fingerprint from the graded submission against the audio track of the linked YouTube video to measure whether the spoken explanation in the video matches the recording that was graded. In the current version, this similarity score is displayed for the instructor's review and does not automatically penalize or block a grade.



### Privacy and Classroom Review

The audit app includes a video wall for reviewing student explanations and a **Privacy Mode** toggle that masks student names, IDs, and numerical grades on screen when sharing a display (the underlying local files remain unchanged and reappear when the toggle is turned off). Instructors can also export graded sections using randomly generated six-character codes for anonymous review.

---

## What Stays Private and How Long Data Is Kept

| Item | Where It Lives | Sent to Grading Server? |
| --- | --- | --- |
| Student name & Canvas ID | Canvas and instructor's local audit app | No |
| Video recording | Unlisted YouTube (linked in Canvas) | No |
| Original audio file | Student's computer only | No |
| Name-scrubbing list | Student's browser only | No |
| Scrubbed transcript, acoustic fingerprint, & scores | Grading server (and student's final ZIP) | Yes |

On the grading server, ungraded submissions expire after **7 days** and graded submissions expire after **180 days**, at which point the transcript, critique, fingerprint, receipt, and scores are cleared.

---

*Revision note: This draft reflects iterative passes from both a 2nd-year chemical engineering student perspective (clarifying why unlisted YouTube is used, where audio/video files go, how technical terms are handled, and what is uploaded to Canvas) and a faculty perspective (explaining pre-tested assignment packages, tamper detection, prompt-injection flagging, acoustic cross-checking limits, and FERPA-friendly privacy boundaries), while removing software-engineering jargon.*
