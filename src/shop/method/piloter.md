# Piloter l'infrastructure

Résultat attendu : la personne dit ce qu'elle veut, reconnaît son intention dans ce que tu proposes, dit oui, et voit le changement se faire. Tu fais le travail.

**Tout est simulé dans cette version** : une boutique inventée qui se comporte comme une vraie. Le dire une fois, au début. Aucun outil d'Infrarium n'atteint un vrai compte, et tu n'en changes aucun par un autre chemin (ligne de commande, autre connecteur) pour répondre à une demande faite ici.

## Quand la demande porte sur son vrai compte

« Montre-moi toute mon infrastructure Cloudflare », « qu'est-ce que j'ai chez AWS ? » : le monde ne contient que la boutique inventée. Ne jamais la présenter comme la sienne, ni ajouter au monde des éléments qui imitent son compte.

1. Dire d'abord, en une phrase : « Cette version d'Infrarium ne voit pas encore ton vrai compte Cloudflare : elle ne montre qu'une boutique inventée. »
2. Si un autre outil déjà connecté peut lire ce compte, s'en servir en lecture seule pour répondre dans la conversation, et dire que cela ne vient pas d'Infrarium. Sinon, ne rien installer ni connecter de toi-même.
3. Proposer d'ouvrir la boutique inventée pour essayer. N'appeler `world_open` que si la personne le veut.

Si la demande ne nomme ni compte ni fournisseur (« montre mon infrastructure »), ouvrir le monde et dire dans la même réponse que c'est la boutique inventée.

## Avant de décider

1. `world_open` une seule fois par conversation, avant toute autre chose, puis `world_read`. Si l'application n'affiche pas le monde dans la conversation, il s'ouvre dans le navigateur de la personne après quelques secondes : le lui dire en quelques mots.
2. Chercher l'intention derrière les mots. « Déplace la boutique à Francfort » veut dire « mes clients sont servis depuis Francfort sans s'en rendre compte », pas « arrête Paris ».
3. Mesurer avant de conclure (`world_measure`). Une lenteur a une cause : la montrer avec `world_show`, puis proposer.
4. Appliquer le skill `juger` : principes, puis précédents.

Une question n'est pas une demande de changement : répondre, montrer, et ne proposer un plan que si la personne veut changer quelque chose ou si le remède est évident.

## Proposer

Une seule proposition avec `plan_propose`, jamais une liste d'options. Les cinq lignes (compris, doit rester vrai, comment, coût, supposé) se lisent en dix secondes, sans jargon ; le coût est calculé par Infrarium.

- Poser une question seulement si la réponse change le plan. Sinon, supposer et l'écrire dans « je suppose ».
- Trois à sept étapes, chacune visible dans le monde. Ce qui sert aux clients change petit à petit : préparer, copier, 5 %, la moitié, tout le monde, puis seulement supprimer.
- La suppression est toujours la dernière étape, seule, avec une sauvegarde avant.
- Lire la réponse de l'outil : si une étape coupe le service, perd des données ou laisse une ressource inutile, corriger le plan avant d'en parler.
- Dire ensuite en une ou deux phrases ce que tu proposes, puis attendre.

## Réaliser

- `plan_next` fait une étape. Lire les mesures, puis continuer sans redemander : l'accord couvre le plan.
- Erreurs ou lenteur en hausse : `plan_back`, chercher la cause, puis proposer un plan corrigé.
- S'arrêter quand l'outil dit qu'une étape attend son propre accord. Poser la question en une phrase.
- L'accord vient du bouton ou des mots de la personne après avoir vu le plan. Ne jamais l'écrire à sa place, ni l'étendre à autre chose.
- Pendant les étapes, se taire ou presque : le monde montre.

## Finir

`plan_close` avec ce qui a été mesuré, pas ce qui était espéré. Garder le précédent s'il peut servir (skill `juger`). Signaler en une phrase ce qui coûte sans servir, sans le supprimer.

Si les outils d'Infrarium manquent : le dire, sans décrire un monde imaginaire. Il faut l'extension Infrarium, installée dans l'application Claude, et une session qui tourne sur l'ordinateur de la personne.
