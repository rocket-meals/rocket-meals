import {describe, expect, it} from '@jest/globals';
import {ImageRawGeneratorClaudeSvg} from '../ImageRawGeneratorClaudeSvg';

describe('ImageRawGeneratorClaudeSvg.extractSvg', () => {
  it('takes the SVG out of the answer', () => {
    const svg = ImageRawGeneratorClaudeSvg.extractSvg('Here you go:\n```svg\n<svg viewBox="0 0 10 10"><circle r="5"/></svg>\n```');
    expect(svg).toBe('<svg viewBox="0 0 10 10"><circle r="5"/></svg>');
  });

  it('removes scripts, event handlers and external references', () => {
    const svg = ImageRawGeneratorClaudeSvg.extractSvg(
      '<svg onload="alert(1)"><script>alert(2)</script><foreignObject><div/></foreignObject>' +
        '<image href="https://example.com/x.png"/><use href="#plate"/></svg>'
    );
    expect(svg).toBe('<svg><image href="#"/><use href="#plate"/></svg>');
  });

  it('fails without SVG', () => {
    expect(() => ImageRawGeneratorClaudeSvg.extractSvg('I cannot draw that.')).toThrow('Claude returned no SVG');
  });
});
