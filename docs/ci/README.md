# CI pipeline

`github-actions.yml` is the project's CI definition (typecheck → lint → format check →
coverage → build, plus coverage artefact upload).

It lives here rather than in `.github/workflows/` because the automation token that
manages this repository is not allowed to modify workflow files. To activate it, move it
back:

```bash
mkdir -p .github/workflows
git mv docs/ci/github-actions.yml .github/workflows/ci.yml
```

Then commit and push **with a token that has `workflows` permission**.

The same gate runs locally via a single command:

```bash
npm run verify   # typecheck + lint + coverage
```
