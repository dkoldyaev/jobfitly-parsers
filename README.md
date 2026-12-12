# @jobfitly/parsers

Parsers that turn the HTML of a job posting into structured data: title, company, location,
salary, description and more. They run in Node.js and in the browser, so the same code powers the
[Jobfitly](https://jobfitly.app) parsing service and its browser extension.

## Supported sources

| Source | Domains |
| --- | --- |
| LinkedIn | linkedin.com |
| Indeed | indeed.com and its country sites (.co.uk, .de, .fr, .ca, .es, .it, .nl, .ch, .at, .be, .pl, .com.au, .co.in, .co.jp, .ie) |
| Glassdoor | glassdoor.com |
| Upwork | upwork.com |
| Habr Career | career.habr.com |
| Avito | avito.ru |
| Rabota.ru | rabota.ru |
| SuperJob | superjob.ru |
| FL.ru | fl.ru |
| GeekJob | geekjob.ru |
| Layboard | layboard.com |
| Any other page | a generic parser based on Mozilla Readability |

## Install

The package is installed from a git tag:

```sh
npm install github:dkoldyaev/jobfitly-parsers#v1.0.0
```

npm builds it on install (`prepare`). Node.js 22.13 or newer.

## Usage

```ts
import { registry } from '@jobfitly/parsers';

const html = await (await fetch(url)).text();
const vacancy = await registry.parse(url, html);
// { url, source: 'LinkedIn', title, company, location, salary, description, ... }
```

`registry.parse` picks the parser by the URL's domain and falls back to the generic parser.
`registry.allParsers()` lists the parsers and their `domains`, for example to build the host
permissions of a browser extension.

In the browser the HTML is parsed with `DOMParser`. In Node.js it is parsed with jsdom, and the
package resolves to its CommonJS build (also from `import`), which is the one that can load jsdom.
Browser bundlers get the ES module build.

## Development

```sh
npm install      # also builds dist/
npm test
npm run typecheck
```

The tests check each parser against saved pages when you point `PARSER_FIXTURES_DIR` at a folder of
HTML files named after the source (`linkedin-*.html`, `indeed-*.html`, ...). Saved pages are not part
of the repository: they can hold personal data of whoever saved them.

To add a source, create a parser in `src/parsers/` extending `BaseParser`, register it in
`src/index.ts`, and add a case to `tests/parsers.test.ts`.

## Releases

A release is a git tag `vX.Y.Z` with the same version in `package.json`. Dependents pin the tag.

## License

MIT
