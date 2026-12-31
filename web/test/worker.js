import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'

// jsdom has no Worker. Use the actual compiled entry point in a separate
// realm so Dart's runtime and its prototype extensions stay out of the UI.
let dispatch
globalThis.tunhubPreviewSync = request => {
  if (!dispatch) {
    const source = readFileSync('public/tunhub-compiler.js', 'utf8')
    dispatch = runInNewContext(`
      globalThis.self = globalThis;
      let response;
      globalThis.postMessage = value => { response = value };
      ${source}
      input => {
        onmessage({ data: JSON.parse(input) });
        return JSON.stringify(response);
      }
    `)
  }
  return JSON.parse(dispatch(JSON.stringify(request)))
}
