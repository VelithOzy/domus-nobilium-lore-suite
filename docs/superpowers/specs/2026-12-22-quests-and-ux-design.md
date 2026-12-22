# Missões, rastreador e correções de usabilidade

Aprovado em 2026-12-22 ("pode fazer").

## Intenção

O diário não deve atrapalhar durante a sessão, e o grupo deve ver as missões sem precisar abri-lo.

## Correções (só problemas medidos)

Medidos com cerca de 400 registros simulados. O visual, as cores e o layout não mudam.

1. Dropdowns continuam abertos quando outra pessoa salva. Digitar uma letra pula para a opção.
2. No celular, a categoria aberta fica visível no índice.
3. O índice mantém a rolagem ao escolher uma pasta e quando alguém salva.
4. O cursor da busca e o foco do teclado sobrevivem a um redesenho (busca, Favoritos, abas, página do registro).
5. Um redesenho só troca o que mudou. Capas já carregadas não piscam.
6. A busca não reprocessa os textos a cada letra. Antes: 51 ms por letra em Crônicas, 326 ms com CPU 4× mais lenta.
7. Os títulos dos panteões usam a fonte serifada (o CSS citava uma variável inexistente).

## Missões

- Nova categoria no topo do índice, logo após Conquistas. Aceita pastas, busca, favoritos, ordenação e ordem manual.
- Abas: Em andamento, Disponíveis, Concluídas, Falhas, com contagem que acompanha a busca.
- Campos: título, quem deu, recompensa, descrição, pasta, objetivos. Sem imagem.
- Objetivos: um clique alterna aberto → concluído → falho → aberto. Na edição: adicionar, reordenar, renomear, remover. Editar nunca desfaz uma marcação feita por outra pessoa enquanto o editor estava aberto.
- Missão principal: uma só para o grupo, precisa estar em andamento. Concluir, falhar ou deixar disponível tira a marca.
- Permissões: mestres e Trusted Players criam, editam, excluem, marcam e escolhem a principal. Os demais leem e fixam no próprio painel. Vale também sem mestre conectado, pela permissão que o módulo já concede.

## Rastreador

- Painel sobre a tela do jogo, com a principal no topo e depois as missões que a pessoa fixou. Missões concluídas ou falhas saem dele.
- Arrasta pelo cabeçalho, recolhe inteiro ou por missão. Posição e fixadas ficam no navegador, como os favoritos.
- Clicar no título abre a missão. Quem pode, marca objetivos ali mesmo.
- Some quando não há nada a mostrar. Cada pessoa pode desligá-lo em Configurações.

## Avisos

Notificação curta para missão nova, concluída ou falha. Quem fez a mudança não recebe.

## Fora do escopo

Missões ou objetivos secretos, submissões, itens arrastáveis como recompensa, notas separadas do mestre, mudança de versão e publicação.

## Abordagens

- **Escolhida:** missão como mais uma categoria do diário, com configuração própria do mundo. Reaproveita pastas, busca, permissões e gravação sem mestre.
- **Módulo separado:** duplicaria gravação e permissões, e você pediu dentro do módulo.
- **Missões como Journal do Foundry:** abriria o caminho para segredos, mas sairia do modelo de permissões e do backup do diário.

Para o redesenho: comparar o HTML de cada região e de cada cartão e trocar só o que mudou. Um framework seria uma dependência nova para o mesmo resultado. Atualizar cada caso à mão espalharia a lógica.
