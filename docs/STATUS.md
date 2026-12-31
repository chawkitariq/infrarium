# Status

31 December 2026. The app replaces the desktop program, its engine and the plugin trials.

## Works

| | Tested with simulated accounts | Used on Windows with a real account |
|---|---|---|
| Reading AWS and Cloudflare | Yes | Yes |
| Removing on AWS | Yes | Yes, with corrections since |
| Creating and changing on AWS with OpenTofu | Yes | Tried once: it stopped halfway on texts that AWS refused. Corrected since, not tried again |
| Finishing or undoing a creation that stopped | Yes | Not yet |
| Commands chosen by Claude, studying a repository | Yes, with a stand-in for `gh` | Tried once |
| The made-up shop | Yes | Simulated by nature |

## Not there yet

- Creating, changing and removing at Cloudflare. `cf` lends its sign-in to no other program, so OpenTofu would need a token of the person.
- Prices read from AWS: the cost is an estimate by Claude.
- Other clouds and servers in the world. Their tools can be used in the conversation, but what they hold is not drawn.
- Recognizing `git` and `ssh` readings, which always wait for the button.
- The app on a phone: the shop works, real accounts need the computer.

## Known limits

- Full access to a computer is generally refused to people outside the organization of the app's author.
- The list of S3 buckets of AWS can name a bucket for a while after its removal. The app hides what it removed for ten minutes.
- The method in `src/shop/method` still has sentences written for the earlier plugin. `src/rules.ts` corrects them for the app.
- macOS was never tried.
