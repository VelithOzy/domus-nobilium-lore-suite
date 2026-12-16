<img src="assets/icon.svg" width="64" height="64" alt="">

# Domus Nobilium Lore Suite

A fullscreen campaign journal for **Foundry VTT 14.371**. Press **J** to open it. Use **Esc** to go back and **/** to search. Works across game systems without additional Foundry modules.

![The achievements gallery with the optional starter set](docs/achievements.png)

## Install

Open **Add-on Modules → Install Module**, paste this manifest URL and select **Install**.

```text
https://github.com/VelithOzy/domus-nobilium-lore-suite/releases/latest/download/module.json
```

Enable **Domus Nobilium Lore Suite** in the world's **Manage Modules** window. Rebind J under **Configure Controls** if another module uses it. **Settings** in the journal and Foundry's module settings let each user follow Foundry's language or select English or Brazilian Portuguese. Existing campaign text keeps its original language.

## The journal

The index on the left lists every kind with its count:

- **Achievements**
- **Entities** — **NPCs**, **Factions**, **Pantheons**, **Places**
- **Lore** — **Theories**, **Preludes**, **Chronicles**

Above the cards:

- **Search** — press **/** to jump to it. Matches names, fields and authors, ignoring accents.
- **Filter** — achievements by **All**, **Unlocked** or **Locked**. NPCs by attitude or **Dead**. Theories by verdict or hint.
- **Sort** — **A–Z** or **Newest**. Theories can also sort by **Most votes**.
- **Bookmarks** — show only bookmarked entries. Bookmark an entry from its page. Bookmarks and notification history are local to each browser, world and user.

Open a card to read the entry. Links in the text open other entries, and **Back to …** returns to the previous one.

## Folders

Every kind except Achievements can use folders. They hang under the open kind in the index. Select the kind itself to see everything, or **No folder** for entries outside any folder.

- **New folder** adds a folder to the open kind. Names are unique within a kind.
- Open a folder to **Rename folder** or **Delete folder**. Its entries stay, without a folder. The GM and the folder's creator can do this.
- Drag a card you can edit onto a folder in the index to move it.
- Or pick the **Folder** on the entry page or in the editor.

## Achievements

- A GM can add nine editable starters to an empty collection. GMs and Trusted Players can create achievements with a title, subtitle and image.
- Each achievement shows a round portrait for every player: the assigned character's image, else the account avatar, else the initials. A GM clicks a portrait to grant the achievement or take it back. Offline players are included.
- The progress row shows **Party** and each player with their count. Select one to filter the gallery.
- Players see **Achievement unlocked** even with the journal closed. Unlocks missed while offline appear on the next login.
- After the first award, only a GM can edit or delete the achievement.

## Entities

- **NPCs** — role, affiliation, last seen, motivation and notes. Attitude (**Allied**, **Neutral**, **Enemy**) and **Dead** are independent.
- **Factions** — leaders, headquarters, goals, allies and rivals.
- **Pantheons** — deities, domains, sacred symbols, rites and tenets, holy sites.
- **Places** — region and notes.

A picture is optional. Without one, the card shows the initials.

## Lore

- **Theories** — Share a suspicion. Each account has one vote. Argue it under **Discussion**. A GM sets the **Verdict** (**Open**, **Confirmed** or **Disproved**) and can give a **Hot or cold?** hint (**Hot**, **Warm** or **Cold**). Everyone sees the hint as a badge.
- **Preludes** and **Chronicles** — character histories, session recaps, timelines and letters. Use headings, bold, italics, lists and pictures on their own line, then **Preview** before saving.

## Images

**Choose image** offers:

- **Built-in relics** — no file permissions needed.
- **Foundry files** — browse Foundry's files.
- **Upload image** — PNG, JPEG, WEBP, GIF or AVIF. The upload opens a cropper framed like the entry's picture (sources up to 20 MB). **Use without cropping** keeps the original, up to 5 MB.
- **Image path in Foundry** — type a path.

GMs and Trusted Players can also add web images by typing an `https` address in the image path field. Players keep web images already in an entry but can't add new ones.

## Permissions and storage

- All entries are visible to the group.
- **Players** can create NPCs, factions, pantheons, places, theories, preludes, chronicles and folders, vote and comment. They can edit or delete their own entries, folders and comments.
- **Trusted Players** can also create achievements and add web images.
- **GMs** can moderate all content, grant achievements, set verdicts and hints and change an entry's author.
- A GM must be connected to save changes. Without one, everyone can still read. A failed save keeps the draft open so you can try again when a GM reconnects.

The journal is stored in world settings. Foundry controls file browsing and uploads through role permissions. Built-in relics work without those permissions. Uploads are stored with the module's persistent files. The GM can select **Download journal backup** under **Settings**. It includes text and image paths, not the image files. Keep a separate backup of the world and files.

## Português (Brasil)

Em **Módulos adicionais → Instalar módulo**, cole o endereço do manifesto acima. Ative o módulo no mundo, pressione **J** e escolha **Português (Brasil)** em **Configurações**.

- **Índice** — **Conquistas**, **Entidades** (**PNJs**, **Facções**, **Panteões**, **Locais**) e **História** (**Teorias**, **Prelúdios**, **Crônicas**). Pressione **/** para buscar. Use os filtros, **Ordenar** e **Favoritos**.
- **Pastas** — todos os tipos, exceto Conquistas, aceitam pastas. Crie com **Nova pasta**. Abra a pasta para renomeá-la ou excluí-la; os registros continuam, sem pasta. Arraste um cartão até a pasta no índice ou escolha a **Pasta** na página do registro.
- **Conquistas** — o mestre pode adicionar nove conquistas iniciais em português. Jogadores de confiança também podem criar conquistas. Só o mestre concede: clique no retrato redondo do jogador na conquista para conceder ou retirar. O retrato é a imagem do personagem atribuído, senão o avatar, senão as iniciais. O jogador vê **Conquista desbloqueada**.
- **Teorias** — vote, discuta e aguarde o **Veredito** do mestre (**Em discussão**, **Confirmada** ou **Refutada**). O mestre também pode dar uma dica de quente ou frio, que todos veem como selo.
- **Imagens** — **Relíquias incluídas**, **Arquivos do Foundry**, **Enviar imagem** (com recorte no formato da imagem do registro) ou **Caminho da imagem no Foundry**. Só o mestre e jogadores de confiança adicionam imagens da web.

Tudo no diário é visível para o grupo. Para salvar, um mestre precisa estar conectado.

## Development

Use Node.js 24 and Chrome. Run `npm ci`, `npm test`, `npm run test:ui` and `npm run build`. The browser suite simulates Foundry clients and document updates. Test the release in a disposable Foundry world before using it in a live campaign. The build produces `dist/module.json` and `dist/module.zip`. The ZIP has the manifest at its root.

Inspired by Simple Quest by TheRipper93. This independent implementation includes original generated fantasy artwork, Lucide icons and the Cinzel, Source Sans 3 and EB Garamond fonts. Third-party licenses are in the assets directory. All rights reserved for the original code.
