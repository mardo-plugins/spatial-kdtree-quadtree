// Isolate Mardo's live UTF-16 ranges from the plain-text processing pipeline.
function activeFence(doc, languages, maxLength) {
  const caret = doc.selection()[0];
  const block = doc.codeBlocks().find(({at, lang}) =>
    at[0] <= caret && caret < at[1] && languages.includes(lang.toLowerCase()));
  if (!block) throw new Error('Move the caret into a ' + languages.join(', ') + ' block.');
  if (block.at[1] - block.at[0] > maxLength) throw new Error('This block exceeds the studio size limit.');
  const lines = doc.readText({range: [...block.at]}).split(/\r?\n/);
  const fence = lines.shift().trimStart().match(/^`{3,}|^~{3,}/)?.[0];
  if (lines[lines.length - 1] === '') lines.pop();
  const end = lines.pop()?.trim();
  if (!fence || !end?.startsWith(fence) || end !== fence[0].repeat(end.length)) {
    throw new Error('Close the Markdown fence before running the studio.');
  }
  return [lines.join('\n'), block.lang.toLowerCase()];
}

export function editorStudio({doc, mardo}, config) {
  let scene = [], turn = 0;
  function available() {
    return mardo.editorInfo({editor: doc.id})?.capped === false;
  }
  function show(ticket, value) {
    if (ticket !== turn || !available()) return;
    const window = mardo.editorInfo({editor: doc.id})?.window;
    if (!window) return;
    const at = {window, place: 'modal'};
    const id = config.name + '-' + ticket;
    scene = [{id, at, ...value}];
  }
  return {
    on: {
      async command({command, editor}) {
        if (editor !== doc.id || !command.startsWith(config.name + '.')) return;
        const action = command.slice(config.name.length + 1);
        if (action !== 'preview' && !Object.hasOwn(config.exports, action)) return;
        const ticket = ++turn;
        scene = [];
        if (!available()) return;
        try {
          const input = activeFence(doc, config.languages, config.limit);
          const result = config.process(...input);
          if (action === 'preview') {
            const svg = config.exports.svg(result);
            // All diagram labels come from validated enums and numeric results.
            const html = '<div style="width:min(86vw,960px)">' +
              svg.replace('<svg ', '<svg style="display:block;width:100%;height:auto;max-height:76vh" ') + '</div>';
            show(ticket, {kind: 'html', html});
          } else {
            const text = config.exports[action](result);
            const ok = await mardo.clipboard({mode: 'write', text});
            show(ticket, {kind: 'text', text: ok ? 'Copied ' + config.labels[action] + '.' :
              'Clipboard unavailable. Nothing was copied.'});
          }
        } catch (error) {
          show(ticket, {kind: 'text', text: config.title + ' — ' + error.message});
        }
      },
      dismiss({id}) {
        if (scene[0]?.id === id) scene = [];
      }
    },
    onRender() { return scene; },
    onUnload() { turn++; scene = []; }
  };
}
