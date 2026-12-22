import { Info } from 'lucide-react';

const metaContent = (name) => document.querySelector(`meta[name="${name}"]`)?.content;

// Reads the metadata from the page <head>, so index.html stays the single source of truth.
export default function AboutTab() {
  const themeColor = metaContent('theme-color');
  const iconUrl = document.querySelector('link[rel="icon"]')?.href;

  const rows = [
    ['Title', document.title],
    ['Description', metaContent('description')],
    ['Site address', window.location.origin],
    ['Language', document.documentElement.lang],
    ['Character set', document.characterSet],
    ['Viewport', metaContent('viewport')],
    ['Theme color', themeColor && (
      <span className="about-inline">
        <span className="about-swatch" style={{ background: themeColor }} />
        {themeColor}
      </span>
    )],
    ['Icon', iconUrl && <img src={iconUrl} alt="Site icon" width={24} height={24} />],
  ].filter(([, value]) => value);

  return (
    <div className="tab-pane animate-fade">
      <div className="card">
        <div className="card-title">
          <Info /> About Me
        </div>
        <dl className="about-list">
          {rows.map(([label, value]) => (
            <div className="about-row" key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      </div>
    </div>
  );
}
