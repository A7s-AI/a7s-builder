// Procedural sunrise mountain SVG backdrop for the Launch Studio prebuilt showcase.
export function sunriseMountainSvg() {
  return `<svg class="scene-art" viewBox="0 0 1000 620" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    <defs>
      <linearGradient id="a7sDemoSky" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#354FB9"/>
        <stop offset="30%" stop-color="#8CA7FF"/>
        <stop offset="58%" stop-color="#F6C8C4"/>
        <stop offset="82%" stop-color="#D97A64"/>
      </linearGradient>
      <linearGradient id="a7sDemoLand" x1="0" y1="0" x2="0.1" y2="1">
        <stop offset="0%" stop-color="#8F3438"/>
        <stop offset="100%" stop-color="#211E4D"/>
      </linearGradient>
      <radialGradient id="a7sDemoSun" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stop-color="#FFF5DE" stop-opacity="0.9"/>
        <stop offset="100%" stop-color="#D97A64" stop-opacity="0"/>
      </radialGradient>
    </defs>
    <rect width="1000" height="620" fill="url(#a7sDemoSky)"/>
    <circle cx="605" cy="255" r="270" fill="url(#a7sDemoSun)"/>
    <circle cx="605" cy="255" r="88" fill="#FFF5DE"/>
    <path d="M0 245 Q130 165 270 235 T560 285 T840 198 L1000 225 V620 H0 Z" fill="url(#a7sDemoLand)" opacity="0.24"/>
    <path d="M0 305 Q175 235 335 320 T685 275 T1000 315 V620 H0 Z" fill="url(#a7sDemoLand)" opacity="0.38"/>
    <path d="M0 385 Q195 310 390 365 T760 340 T1000 385 V620 H0 Z" fill="url(#a7sDemoLand)" opacity="0.54"/>
    <path d="M0 448 Q220 365 445 435 T820 415 T1000 448 V620 H0 Z" fill="url(#a7sDemoLand)" opacity="0.72"/>
    <path d="M0 515 Q260 445 510 510 T870 480 T1000 508 V620 H0 Z" fill="url(#a7sDemoLand)" opacity="0.9"/>
  </svg>`
}
