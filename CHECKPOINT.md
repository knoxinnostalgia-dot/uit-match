# UIT Match · local development checkpoint

Started at `51db0df`. This is a development snapshot. No public release or migration of live accounts was performed.

## Resume locally

Use Node 24 and npm from the repository root. Run `npm ci`, then `npm run dev`. Open <http://127.0.0.1:5173/>. The local API listens on port 4000. No seed or reset is needed. Those commands can erase existing records.

Run `node --test server/test/flows.test.js` for the isolated synthetic account lifecycle. It uses in-memory SQLite and reserved test domains. Run `npm run build` to type-check and create the web bundle.

## What changed

- One anatomical WebGL heart pulses against a layered sky. Scroll, swipe, use the keyboard or use the next button to reach the hands and then make contact. Reduced motion and unavailable WebGL use staged stills. Sound starts off. The Web Audio heartbeat and contact pulse are synthesized locally. Scrubbing is silent.
- Preserve the approved hands in `web/public/entrance/reaching.webp`. The two sides of the original generated image are independently positioned on shallow relief meshes with fingertip anchors. These are fixed-view surfaces with depth, not fully rigged hands. The heart uses the existing project model.
- Sign-in and account creation have an illustrated night campus, loading and validation feedback, and one animated SVG star. It receives only a focus pose. No input values are sent to the artwork.
- Profiles include display names, enrollment details, visibility controls, interests, intentions, prompts, photos, discovery consent and pause. The [UIT degree list](https://www.uit.edu.mm/degree-programs) informed the seven specializations. The four years and two semesters per year reflect the requested product settings. Confirm those rules with the institution.
- Server-backed discovery filters, pass rewind, photo and prompt likes, mutual matches, chat and unread counts use local persistence. Access checks cover photos, matches and messages. Uploads are decoded and re-encoded. Reports require an approved moderator to review. Local deletion requires password confirmation.
- The integration test exercises three synthetic adults, profile boundaries, pause, media access, mutual likes, messaging and throttling, unmatch, block, moderator permissions, suspension, session revocation and deletion.

## Before launch

- Campus domain checks do not prove mailbox ownership or enrollment. Age is self-reported. Arrange institution approval, verification, adult safeguards and staffed moderation before inviting real students. Moderator access requires a trusted operator to provision the reviewed account in `moderators`. No public sign-up grants the role.
- Review session rotation and migration. Older sessions may require a new login. Review evidence retention, legacy uploads, backups and deletion with the operator. SQLite is the tested configuration. The optional Blob persistence path has not been validated for concurrent use and deletion is disabled there.
- Confirm distribution rights for the inherited heart model. Test on physical phones and Safari, review the audio on speakers and profile the lazy 3D bundle. Desktop Chromium and mobile viewport checks do not cover device performance.
