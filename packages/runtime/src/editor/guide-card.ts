// The guide's phone (#98, #847): its own code and QR, for whoever runs the session. The guide's
// phone runs tours with presenter notes, marks recording chapters and pauses the phones. Its one
// home is Present › Guide's phone…; a slideshow links there. The code is only ever shown to the
// operator, never on the TV or the table.
import { el } from '../controller/controls.ts';
import { qrSvg } from '../phone/join.ts';

export function guideCard(send: (method: string, params: object) => Promise<any>): HTMLElement {
  const body = el('div', 'ed-guide-body');
  void (async () => {
    try {
      const guide: { code: string; url: string | null } | null = await send('session.guide', {});
      if (!guide) throw new Error('the host did not answer');
      const url = guide.url ?? `${location.origin}/guide?g=${guide.code}`;
      const qr = el('div', 'ed-guide-qr');
      qr.append(qrSvg(url));
      const text = el('div', 'ed-guide-text');
      const where = new URL(url);
      text.append(
        el('p', undefined, 'Scan it with the guide’s phone, or open the address and type the code.'),
        el('p', 'ed-guide-address', `${where.host}/guide`),
        el('p', 'ed-guide-code', guide.code),
        el('p', 'ed-hint', 'This code is not the visitors’ one, and is never shown on the TV or the table.'),
      );
      body.append(qr, text);
    } catch (error) {
      body.append(el('p', 'ed-hint', `The guide’s code is not available: ${(error as Error).message}`));
    }
  })();
  return body;
}
