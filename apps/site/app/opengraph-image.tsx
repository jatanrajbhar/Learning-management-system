import { ImageResponse } from 'next/og';

export const alt = 'Webwright Academy — Full-stack web development courses';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

/** Typographic share image: deep teal background, warm-white text, one saffron rule. */
export default function OpenGraphImage() {
  return new ImageResponse(
    <div
      style={{
        width: '100%',
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        background: '#17140F',
        color: '#F5F0E6',
        padding: '72px 80px',
        fontFamily: 'Georgia, serif',
      }}
    >
      <div style={{ display: 'flex', fontSize: 34, fontWeight: 700 }}>Webwright Academy</div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 28 }}>
        <div style={{ display: 'flex', width: 96, height: 4, background: '#C9A45C' }} />
        <div
          style={{
            display: 'flex',
            fontSize: 68,
            lineHeight: 1.1,
            color: '#F5F0E6',
            maxWidth: 900,
          }}
        >
          Full-stack web development, built from first principles.
        </div>
        <div style={{ display: 'flex', fontSize: 28, color: '#C2CDCB' }}>
          JavaScript · React · Node.js · SQL · Deployment
        </div>
      </div>
    </div>,
    size,
  );
}
