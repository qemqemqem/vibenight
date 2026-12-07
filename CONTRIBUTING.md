# Contributing to vibenight

Anyone with a GitHub account can add a piece to the big screen. You don't need
permission: fork the repo and open a pull request from your fork.

- **People:** the README's [Make something](README.md#make-something) walks
  through it, including a no-terminal route on github.com.
- **Coding agents:** [AGENTS.md](AGENTS.md) is the contract: the quick start,
  `vibe.yaml`, the SDK, and what CI checks.

The short version:

```bash
gh repo fork qemqemqem/vibenight --clone && cd vibenight && npm install
npm run new -- my-piece && npm run dev -- my-piece
npm run check -- my-piece
git checkout -b my-piece && git add library/my-piece && git commit -m "Add my-piece"
git push -u origin my-piece && gh pr create --fill
```

A PR that only changes your own `library/<your-piece>/` folder, with `author:`
in its `vibe.yaml` set to your GitHub login, merges itself once its checks pass.
If a check fails, a bot comment on the PR says why and how to fix it: push the
fix to the same branch.

**The engine** (everything outside `library/`) is changed only by the
maintainers in `.github/MAINTAINERS`. Bugs and ideas are welcome as
[issues](https://github.com/qemqemqem/vibenight/issues).
