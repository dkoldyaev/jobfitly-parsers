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
| hh.ru | hh.ru |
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

The tests run every parser on saved vacancy pages in `tests/fixtures/` and compare the whole result
with `tests/fixtures/expected/<page>.json`. A parser change shows up there as a diff: review it, then
accept it with `npm test -- -u`. Pages a parser reads only partly are listed in `knownGaps` in
`tests/parsers.test.ts` with the reason.

### Adding a saved page

Pages saved from a browser carry the session of whoever saved them. Anonymize a page before adding it:

```sh
npm run fixture -- ~/Downloads/page.html tests/fixtures/<source>-<n>.html --redact "Your Name" --redact yourlogin
```

The script drops scripts (JSON-LD stays), styles, media, tracking attributes, form values and link
query strings, masks e-mail addresses and phone numbers, clears account widgets that sites mark as
private, and replaces every `--redact` text. Read the result before committing it: search it for your
name, login, city and anything else that identifies you.

To add a source, create a parser in `src/parsers/` extending `BaseParser`, register it in
`src/index.ts`, add its URL to `sources` in `tests/parsers.test.ts` and at least one saved page.

## Releases

A release is a git tag `vX.Y.Z` with the same version in `package.json`. Dependents pin the tag.

## License

MIT
