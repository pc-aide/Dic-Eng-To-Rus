# Dic Eng-To-Russ

---

## web app 
* https://pc-aide.github.io/Dic-Eng-To-Rus/0-50/

<img src="https://i.imgur.com/quUwsC5.png">

---

## mp3
1. https://context.reverso.net/traduction/russe-francais/%D0%BC%D0%B0%D0%BC%D0%B0
2. https://en.openrussian.org/?search=%D0%B8%D0%BC%D1%8F

## QA — ajout d’un mot

Le test de performance est réalisé avec le framework Playwright. À chaque ajout dans `0-50/dictionary.js`, ajouter aussi les fichiers image et audio correspondants dans `0-50/`, puis lancer les tests Playwright avant de valider le changement :

```sh
npm install
npx playwright install chromium
npm test
```

Les tests vérifient que les numéros de mots sont continus et que chaque image et chaque fichier MP3 est disponible. Ils parcourent ensuite tous les mots dans l’ordre et contrôlent que l’image s’affiche et que le son associé démarre sans décalage notable au passage au mot suivant : moins d’une seconde pour afficher l’image après le début de la transition, et moins de 500 ms d’écart entre l’image et le son.
