# Nebulock

Nebulock is a JavaScript obfuscator. You paste in (or upload) a `.js` file,
pick how strong you want the obfuscation to be, and it gives you back a
working version of your code that's hard to read — useful if you're
shipping client-side JS and don't want people casually opening dev tools
and reading your source.

It's not a minifier and it's not a regex trick. It actually parses your
code into a syntax tree and rewrites it (renaming variables, hiding
strings, scrambling control flow, etc.) while keeping it functionally
identical to the original.

## The four levels

- **Simple** — renames variables, hides strings. Fast, light protection.
- **Difficult** — also pulls all your strings into a scrambled array.
- **Intense** — also flattens control flow and encrypts/rotates the string array.
- **Nouns** — everything above, turned up as far as it goes.

## Running it

No install, no build, no server. Just open `index.html` in a browser.

Developer: Killa (Saftoiu David)

## License

MIT License — Copyright © 2026 Saftoiu David (Killa). See [LICENSE](LICENSE).
