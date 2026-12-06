# CI pipeline и правило `workflows-updates`

## Где лежит файл

Единственное место для CI в этом репозитории:

```
.github/workflows-updates/ci.yml
```

Файл **никогда** не коммитится в `.github/workflows/`. Активацию (перемещение в
`.github/workflows/`) выполняет владелец репозитория вручную.

## Почему так

1. **Права токена.** Автоматизация этого репозитория работает под GitHub App без
   разрешения `workflows`: попытка запушить файл в `.github/workflows/` отклоняется
   (`refusing to allow a GitHub App to create or update workflow … without workflows
permission`). Обходной путь «не пушить туда вообще» надёжнее, чем ловить отказ на
   каждом коммите.
2. **Осознанная активация.** Workflow — это исполняемый код с доступом к секретам и
   раннеру. Держать его вне активной папки и включать руками — понятная граница:
   изменения CI не начинают действовать незаметно.

## Как активировать

```bash
mkdir -p .github/workflows
git mv .github/workflows-updates/ci.yml .github/workflows/ci.yml
git commit -m "ci: активировать workflow"
git push            # нужен токен с правом workflows
```

Обратное изменение (правка пайплайна) делается там же, где файл лежит: если workflow
уже активирован, правьте `.github/workflows/ci.yml`; если нет — правьте
`.github/workflows-updates/ci.yml` и переносите при активации. Дублировать файл в двух
местах нельзя.

## Что делает пайплайн

`ci.yml` (Node из `.nvmrc`) выполняет: `npm ci` → `typecheck` → `lint` →
`format:check` → `test:coverage` → `build`, затем выгружает `coverage/` артефактом.
Для PR он запускается на `pull_request`, для `main` — на `push`, с отменой устаревших
прогонов через `concurrency`.

## Локальный эквивалент

```bash
npm run verify   # typecheck + lint + coverage (тот же гейт, что в CI)
npm run build    # однофайловая production-сборка
```

`npm run verify` — обязательный минимум перед PR; CI добавляет к нему `format:check` и
сборку.
