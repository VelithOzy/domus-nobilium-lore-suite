<img src="assets/icon.svg" width="64" height="64" alt="">

# Domus Nobilium Lore Suite

A fullscreen campaign journal for **Foundry VTT 14.371**. Press **J** to open it. Use **Esc** to go back and **/** to search. Works across game systems without additional Foundry modules.

![The achievements gallery](docs/achievements.png)

## Install

Open **Add-on Modules → Install Module**, paste this manifest URL and select **Install**.

```text
https://github.com/VelithOzy/domus-nobilium-lore-suite/releases/latest/download/module.json
```

Enable **Domus Nobilium Lore Suite** in the world's **Manage Modules** window. Rebind J under **Configure Controls** if another module uses it. **Settings** in the journal and Foundry's module settings let each user follow Foundry's language or select English or Brazilian Portuguese. Existing campaign text keeps its original language. **Settings** also has **Reading font** (**Serif** or **Sans-serif**) and **Text size** (**Normal**, **Large** or **Extra large**) for long texts. Each user chooses their own.

## The journal

The index on the left lists every kind with its count:

- **Achievements**
- **Quests**
- **Lore** — **NPCs**, **Factions**, **Gods & Entities**, **Places**
- **Stories** — **Theories**, **Preludes**, **Chronicles**

Above the cards:

- **Search** — press **/** to jump to it. Matches names, fields and authors, ignoring accents.
- **Filter** — achievements by **All**, **Unlocked** or **Locked**. NPCs by attitude or **Dead**. Theories by verdict or hint. Quests have a tab for each status.
- **Sort** — **Manual order**, **A–Z** or **Newest**. Theories also offer **Most votes**. Achievements always follow the shared order.
- **Reorder** — GMs and Trusted Players can drag a card onto another card in the same grid or list. This saves the order for the whole group. Within Gods & Entities, drag within a pantheon or use the index to change pantheons.
- **Bookmarks** — show only bookmarked entries. Bookmark an entry from its page. Bookmarks and notification history are local to each browser, world and user.

Open a card to read the entry. Links in the text open other entries, and **Back to …** returns to the previous one.

## Folders

Every kind except Achievements can use folders. They hang under the open kind in the index. Select the kind itself to see everything, or **No folder** for entries outside any folder.

- **New folder** adds a folder to the open kind. Names are unique within a kind.
- Open a folder to **Rename folder** or **Delete folder**. Its entries stay, without a folder. GMs, Trusted Players and the folder's creator can do this.
- Drag a card you can edit onto a folder in the index to move it.
- Or pick the **Folder** on the entry page or in the editor.
- Under **Gods & Entities** a folder is a pantheon, and the labels say **Pantheon**.

## Achievements

- GMs and Trusted Players can add nine editable starters to an empty collection or create achievements with a title, subtitle and an optional square image. Without an image, the achievement shows a trophy.
- Each achievement shows a round portrait for every player: the assigned character's image, else its token image, else the account avatar, else the initials. A GM or Trusted Player clicks a portrait to grant the achievement or take it back. Offline players are included.
- The progress row shows **Party** and each player with their count. Select one to filter the gallery.
- Players see **Achievement unlocked** even with the journal closed. Unlocks missed while offline appear on the next login.
- GMs and Trusted Players can edit or delete achievements even after an award.

## Quests

- GMs and Trusted Players create quests with a giver, a reward, objectives and a description. Everyone reads them.
- The tabs are **In progress**, **Available**, **Completed** and **Failed**. A GM or Trusted Player changes the status on the quest's page.
- A GM or Trusted Player clicks an objective to mark it done, failed or open again, on the quest's page or in the tracker. The editor is only for adding, rewording, reordering or removing objectives.
- **Make main quest** marks the group's main quest. There is one at a time, and it must be in progress.
- The tracker on the game screen shows the main quest and the quests each person pinned with **Pin to tracker**. Drag it by its title, fold it with the arrow, or select a quest to open it. Pins and position are local to each browser, world and user. Each user can turn the tracker off under **Settings → On-screen quest tracker**.
- A short notice announces new, completed and failed quests to everyone except the person who made the change.

## Lore

- **NPCs** — role, affiliation, last seen, motivation and notes. Attitude (**Allied**, **Neutral**, **Enemy**) and **Dead** are independent.
- **Factions** — leaders, headquarters, goals, allies and rivals.
- **Gods & Entities** — one entry per god or entity: epithet, domains, symbols, tenets and rites, holy sites and notes. With no pantheon selected, the cards are grouped by pantheon.
- **Places** — region and notes.

A picture is optional. Without one, the card shows the initials.

## Stories

- **Theories** — Share a suspicion. Each account has one vote. Argue it under **Discussion**. A GM or Trusted Player sets the **Verdict** (**Open**, **Confirmed** or **Disproved**) and can give a **Hot or cold?** hint (**Hot**, **Warm**, **Cold** or **Brainrot**). Everyone sees the hint as a badge.
- **Preludes** and **Chronicles** — character histories, session recaps, timelines and letters. Use headings, bold, italics, lists and pictures on their own line, then **Preview** before saving.
- The author, GMs and Trusted Players can change a prelude. Everyone else opens it read-only.

## Images

Large cover uploads include a small WebP for cards. Opening an entry still shows the full image. For existing local pictures the browser creates and reuses thumbnails as you scroll. External images without thumbnails load on demand.

**Choose image** offers:

- **Foundry files** — opens Foundry's own file browser, so it works with the storage of hosted Foundry services. The journal steps aside while it is open and comes back with your unsaved form.
- **Upload image** — PNG, JPEG, WEBP, GIF or AVIF. The upload opens a cropper framed like the entry's picture; achievements are cropped square (sources up to 20 MB). **Use without cropping** keeps the original, up to 5 MB.
- **Image path in Foundry** — type a path.

GMs and Trusted Players can also add web images by typing a web address in the image path field. Players can use pictures from the world's own file storage, including uploads a host serves from a web address, and keep web images already in an entry, but can't add other web addresses.

If an upload or the file browser fails, the message shows the reason Foundry gave. Details are in the browser console (F12), on lines starting with `domus-nobilium-lore-suite |`.

## Permissions and storage

- All entries are visible to the group.
- **Players** can create NPCs, factions, gods and entities, places, theories, preludes, chronicles and folders, vote and comment. They can edit or delete their own entries, folders and comments, and read everyone else's.
- **Trusted Players** and **GMs** can edit, organize and delete all entries and folders, moderate comments, manage achievements and quests, assign authors, add web images and set verdicts and hints. Trusted Players still appear in the player roster.
- Players need a connected GM to save changes. Without one, they can still read, and a failed save keeps the draft open so they can try again when a GM reconnects.
- Trusted Players save even when no GM is connected. To allow this, the module gives Trusted Players Foundry's **Modify Configuration Settings** permission the next time a GM logs in. That permission also lets them change other world settings. A GM can turn off **Trusted Players save without a GM** in the module settings to take it back.

The journal is stored in world settings. Foundry controls file browsing and uploads through role permissions. Uploads are stored with the module's persistent files, or in a `domus-nobilium-lore-suite` folder of the world's file storage when the host doesn't allow that. GMs and Trusted Players can select **Download journal backup** under **Settings**. It includes text and image paths, not the image files. Keep a separate backup of the world and files.

## Português (Brasil)

Em **Módulos adicionais → Instalar módulo**, cole o endereço do manifesto acima. Ative o módulo no mundo, pressione **J** e escolha **Português (Brasil)** em **Configurações**.

- **Índice** — **Conquistas**, **Missões**, **Lore** (**PNJs**, **Facções**, **Deuses e Entidades**, **Locais**) e **História** (**Teorias**, **Prelúdios**, **Crônicas**). Pressione **/** para buscar. Use os filtros, **Ordenar** e **Favoritos**.
- **Ordem manual** — mestres e jogadores de confiança podem arrastar um cartão sobre outro na mesma grade ou lista. A ordem fica salva para todo o grupo. Para trocar de panteão, arraste o cartão até a pasta no índice.
- **Pastas** — todos os tipos, exceto Conquistas, aceitam pastas. Crie com **Nova pasta**. Abra a pasta para renomeá-la ou excluí-la; os registros continuam, sem pasta. Arraste um cartão até a pasta no índice ou escolha a **Pasta** na página do registro. Em **Deuses e Entidades**, cada pasta é um panteão.
- **Conquistas** — mestres e jogadores de confiança podem adicionar nove conquistas iniciais ou criar outras. Clique no retrato do jogador para conceder ou retirar uma conquista. O jogador recebe o aviso **Conquista desbloqueada**.
- **Missões** — mestres e jogadores de confiança criam missões com quem deu, recompensa, objetivos e descrição, e todos leem. As abas são **Em andamento**, **Disponíveis**, **Concluídas** e **Falhas**. Clique em um objetivo para marcá-lo como concluído, falho ou aberto de novo, sem abrir o editor. **Tornar principal** destaca a missão principal do grupo, uma por vez.
- **Rastreador de missões** — fica na tela do jogo com a missão principal e as que cada pessoa fixou. Arraste pelo título, recolha pela seta ou clique em uma missão para abri-la. Cada pessoa pode desligá-lo em **Configurações**.
- **Teorias** — mestres e jogadores de confiança podem dar o **Veredito** (**Em discussão**, **Confirmada** ou **Refutada**) e marcar a dica como **Quente**, **Morno**, **Frio** ou **Brainrot**. Todos podem filtrar por essas opções.
- **Deuses e Entidades** — um registro por deus ou entidade: epíteto, domínios, símbolos, preceitos e ritos, locais sagrados e anotações. Sem panteão selecionado, os cartões aparecem agrupados por panteão.
- **Permissões** — mestres e jogadores de confiança podem editar e excluir qualquer registro ou pasta, alterar a autoria, moderar comentários e baixar uma cópia do diário nas configurações. Os demais jogadores podem editar os próprios registros.
- **Imagens** — **Arquivos do Foundry** (abre o navegador de arquivos do próprio Foundry, e por isso funciona em serviços de hospedagem), **Enviar imagem** (com recorte no formato da imagem do registro; quadrado nas conquistas) ou **Caminho da imagem no Foundry**. Só o mestre e jogadores de confiança adicionam imagens de outros endereços da web. Se o envio falhar, a mensagem mostra o motivo, e o console do navegador (F12) traz os detalhes.
- **Miniaturas** — ao enviar capas grandes, o diário salva uma versão WebP leve para os cartões. A ficha mantém a imagem em tamanho completo. Para imagens locais antigas, o navegador cria miniaturas conforme você rola a página.
- **Leitura** — em **Configurações**, cada pessoa escolhe a **Fonte de leitura** (serifada ou sem serifa) e o **Tamanho do texto**.

Tudo no diário é visível para o grupo. Para salvar, um mestre precisa estar conectado.

## Development

Use Node.js 24 and Chrome. Run `npm ci`, `npm test`, `npm run test:ui` and `npm run build`. The browser suite simulates Foundry clients and document updates. Test the release in a disposable Foundry world before using it in a live campaign. The build produces `dist/module.json` and `dist/module.zip`. The ZIP has the manifest at its root.

Inspired by Simple Quest by TheRipper93. This independent implementation includes original generated fantasy artwork, Lucide icons and the Literata and Source Sans 3 fonts. Third-party licenses are in the assets directory. All rights reserved for the original code.
