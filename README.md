<img src="assets/icon.svg" width="64" height="64" alt="">

# Domus Nobilium Lore Suite

A fullscreen campaign journal for **Foundry VTT 14.371**. Press **J** to open it. Use **Esc** to go back and **/** to search. Works across game systems without additional Foundry modules.

![The achievements gallery with the optional starter set](docs/achievements.png)

## Install

Open **Add-on Modules → Install Module**, paste this manifest URL and select **Install**.

```text
https://github.com/VelithOzy/domus-nobilium-lore-suite/releases/latest/download/module.json
```

Enable **Domus Nobilium Lore Suite** in the world's **Manage Modules** window. Rebind J under **Configure Controls** if another module uses it. The gear in the journal and Foundry's module settings let each user follow Foundry's language or select English or Brazilian Portuguese. Existing campaign text keeps its original language.

## At the table

- **Achievements** — A GM can add nine editable starters to an empty collection. GMs and Trusted Players can also create awards with a title, subtitle and image. Choose a built-in relic, browse Foundry icons, enter a local path or upload an image. Use **Award** to select one or more players, including offline accounts. Recipients see a notification even with the journal closed. Missed unlocks appear on the next login. Filter by player or see party progress across everyone.
- **Entities** — Record an NPC's role, faction, whereabouts, motivation and notes. Death is independent of attitude. Track faction leaders, headquarters, goals, alliances and rivalries. Catalog pantheons by deities, domains, symbols, rites and holy sites.
- **Lore → Theories** — Discuss evidence, toggle one vote per account and sort by votes or date. A GM can mark a theory confirmed or disproved.
- **Lore → Preludes** — Write character histories with headings, bold, italics and inline pictures. Use the image tool on a new line, edit the description or path directly, then preview before saving.
- **Bookmarks** — Mark entries for quick access. Bookmarks and notification history are local to each browser, world and user.

## Permissions and storage

All entries are visible to the group. Players can edit or delete their own entries and comments. GMs can moderate all content and are the only users who can grant achievements or change an achievement after its first award. Awards belong to player accounts. An active GM must be online to save changes.

Foundry controls file browsing and uploads through role permissions. Built-in relics work without those permissions. Uploads accept PNG, JPEG, WEBP, GIF and AVIF up to 5 MB, stored with the module's persistent files. The GM can export the shared world setting as JSON from the gear menu. It includes image references. Keep a separate backup of the world and files.

## Português (Brasil)

Em **Módulos adicionais → Instalar módulo**, cole o endereço do manifesto acima. Ative o módulo no mundo, pressione **J** e escolha **Português (Brasil)** na engrenagem. O mestre pode adicionar nove conquistas iniciais em português antes de criar a primeira conquista. Jogadores de confiança também podem criar conquistas. Só o mestre pode concedê-las. Todos podem registrar entidades, discutir teorias, votar e escrever prelúdios. Para salvar, um mestre precisa estar conectado.

## Development

Use Node.js 24 and Chrome. Run `npm ci`, `npm test`, `npm run test:ui` and `npm run build`. The browser suite simulates Foundry clients and document updates. Test the release in a disposable Foundry world before using it in a live campaign. The build produces `dist/module.json` and `dist/module.zip`. The ZIP has the manifest at its root.

Inspired by Simple Quest by TheRipper93. This independent implementation includes original generated fantasy artwork, Lucide icons and the Cinzel and Source Sans 3 fonts. Third-party licenses are in the assets directory. All rights reserved for the original code.
