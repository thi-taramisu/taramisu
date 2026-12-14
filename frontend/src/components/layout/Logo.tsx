/** TARAmisu wordmark in the current text colour, so it follows the surface it sits on. Size it by its height. */
export function Logo({ className }: { className?: string }) {
  return (
    // i18n-allow-next-line
    <svg role="img" aria-label="TARAmisu" viewBox="0 0 1766 170" fill="currentColor" className={className}>
      <path d="M0,.5h177.5v32h-74.5v136.5h-32.5V32.5H0V.5Z" />
      <path d="M217.5,169L314.5,1h26l95.5,168h-38l-70.5-123-73,123H217.5Z" />
      <path d="M501,.5h116c29.3,0,52.5,23.6,52.5,53s-21,51.5-52.5,54l53.5,61.5h-43.5l-54-61h-39.5v61h-32.5v-93h115.5c13,0,22-9.8,22-22.5s-9.5-21-22-21h-115.5V.5Z" />
      <path d="M718.5,169L814,1h26.5l95.5,168h-38l-70.5-122.5-73,122.5H718.5Z" />
      <path d="M997,1h29l69.5,83L1165.5,1h30v168h-32.5V59.5l-67.5,74.5-66.5-74.5v109.5h-32V1Z" />
      <path d="M1270,1h32v168h-32V1Z" />
      <path d="M1534.5.5h-122.5c-27.6,0-50,22.5-50,50.5s22.5,49.5,50,49.5h80c11.2,0,19.5,8,19.5,18.8s-8.7,18.2-19.5,18.2h-127.5v32h127.5c28.3,0,51-22.2,51-50.2s-22.7-50.3-51-50.3h-80c-10.8,0-18.5-7.5-18.5-18s8-18.5,18.5-18.5h122.5V.5Z" />
      <path d="M1602.5,1h31.5v102.5c0,19.7,14.6,34,34.5,34h30c20,0,35-14.3,35-34V1h32v102.5c0,37-30,66-67,66h-30c-37,0-66-29-66-66V1Z" />
    </svg>
  )
}
