# Security

Please use [private vulnerability reporting](https://github.com/VelithOzy/domus-nobilium-lore-suite/security/advisories/new) for sensitive reports. Include the module version, Foundry build, user role and a minimal example with fictional data.

Use the latest release on Foundry 14.371. Only grant file permissions to people you trust. Every entry, award and discussion is shared with all connected users. The journal is unsuitable for GM secrets. The latest player request is stored in a Foundry User flag. Bookmarks and notification receipts are stored in the local browser.

Foundry authenticates document updates. The active GM checks the triggering account and current role, validates allowed fields and serializes writes to a world setting. Image addresses are checked: files inside Foundry, or http(s) addresses. Players may only add web images that come from the world's own file storage; the GM and trusted players may add others. Prelude text accepts limited markup and escapes HTML.

Back up the world and the persistent upload directory before upgrades. A journal JSON export contains content and image paths. Back up image files separately.
