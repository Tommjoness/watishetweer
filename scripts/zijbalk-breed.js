"use strict";

/* Zijbalk "Snel naar" vanaf 1920px: maten en leesbaarheid, één bron voor de weerpagina's (apply-weerkop-k2-20261124.js)
   en de subpagina's (apply-sitekop-20261124.js), zodat het menu overal op dezelfde plek staat.

   Het menu hoort bij de weerpagina en schuift ermee mee. De weerpagina zelf blijft 1600px breed, anders wordt de
   grafiek smaller dan de afgesproken 940px. Daarom groeit het menu alleen met de ruimte ernaast:
     1920px        276px menu, 16px van de rand, 8px tussenruimte (zoals voorheen);
     tot 1972px    het menu groeit naar 328px;
     tot 1996px    de tussenruimte groeit naar 32px;
     vanaf 2352px  de weerpagina staat in het midden en het menu ertegenaan (voorheen bleef het aan de rand). */
const GRENS=1920;
const BREEDTE="clamp(276px,calc(100vw - 1644px),328px)";
const LINKS="max(16px,calc(50vw - 1160px))";
const VEL_LINKS="max(clamp(300px,calc(100vw - 1620px),376px),calc(50vw - 800px))";

/* rail: klasse op <html>; balk: de kop waarin het menu staat. Links in de volle tekstkleur, kopjes rustiger; de rij
   loopt 8px door in de binnenmarge van het paneel, zodat het vlak bij aanwijzen en focus breder is dan de tekst. De focusrand
   valt naar binnen (het paneel knipt af wat erbuiten valt); de algemene focusregel van de weerpagina's is !important. */
function zijbalkStijl(rail,balk){
  const paneel=`html.${rail} ${balk} .wiw-menu-paneel`;
  return `@media(min-width:${GRENS}px){
  ${paneel}{left:${LINKS};width:${BREEDTE}}
  ${paneel} .wiw-menu-groep>.wiw-menu-kop,${paneel} .wiw-menu-groep[open]>.wiw-menu-kop{font-size:14px;letter-spacing:.01em;text-transform:none;color:var(--ink-70,#4a5650)}
  ${paneel} .wiw-menu-groep>.wiw-menu-kop:hover{color:var(--ink,#152019)}
  ${paneel} ul{padding-left:0}
  ${paneel} a{margin:0 -8px;padding-left:8px;padding-right:8px;font-size:16px;color:var(--ink,#152019)}
  ${paneel} a:hover,${paneel} a:focus-visible{background:var(--sheet,#fff);background:color-mix(in srgb,var(--ink,#152019) 9%,transparent)}
  ${paneel} a:focus-visible,${paneel} .wiw-menu-kop:focus-visible{outline-offset:-2px!important}
}
/* Lage vensters (tot en met 960px hoog) houden hun bestaande compacte regels. */
@media(min-width:${GRENS}px) and (min-height:961px){
  ${paneel} .wiw-rail-kop{margin-top:12px;font-size:24px}
  ${paneel} .wiw-menu-groep+.wiw-menu-groep{margin-top:8px}
}`;
}

module.exports={GRENS,BREEDTE,LINKS,VEL_LINKS,zijbalkStijl};
