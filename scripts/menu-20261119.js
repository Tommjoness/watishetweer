/* Menu en zijbalk (UI PR #2, eigenaar 19 november).
   Het menu is een <details>-element in de bovenbalk: het opent en sluit zonder
   JavaScript met muis, toetsenbord (Enter/Spatie) en schermlezer. Deze laag
   voegt alleen toe wat <details> zelf niet doet:
   - Escape sluit het menu en zet de focus terug op de menuknop;
   - een klik buiten het menu of op een link in het menu sluit het;
   - vanaf 1920px (zelfde grens als de subpagina's, eigenaar 25 november; daaronder zou de grafiek te smal worden) staat hetzelfde menu
     permanent open als zijbalk links tegen de rand (zelfde plek als op de
     subpagina's, eigenaar 25 november); de knop is dan verborgen
     (CSS). De zijbalk staat vast bij het scrollen en schuift mee omhoog zodra
     het einde van het vel in beeld komt, zodat hij nooit over de plaatscontext
     of de populaire plaatsen eronder valt;
   - bij het verkleinen van het venster onder 1920px gaat het menu weer dicht;
   - de vier groepen zijn zelf ook <details> (titel klikbaar, links na een
     klik); er staat er één tegelijk open (name-attribuut, met dezelfde regel
     hier voor browsers zonder dat attribuut). In de zijbalk ("Snel naar",
     276px, K2) staan alle groepen open; Escape sluit de groep waar de focus
     in staat.
   Er is één menu in de pagina; de zijbalk is hetzelfde element. */
(function(root){
"use strict";
var RAIL_MIN=1920,RAIL_BREEDTE=276,RAIL_LINKS=16,RAIL_BOVEN=16,RAIL_ONDER=16;
function init(){
  var doc=root.document,menu=doc.getElementById("wiw-menu");
  if(!menu||menu.getAttribute("data-wiw-menu")==="klaar")return;
  menu.setAttribute("data-wiw-menu","klaar");
  var knop=menu.querySelector("summary"),paneel=menu.querySelector(".wiw-menu-paneel"),html=doc.documentElement;
  var mq=typeof root.matchMedia==="function"?root.matchMedia("(min-width: "+RAIL_MIN+"px)"):null;
  var rail=function(){return !!(mq&&mq.matches);};
  var gepland=false;
  function plaats(){
    gepland=false;
    if(!paneel)return;
    if(!rail()){paneel.style.left="";paneel.style.top="";paneel.style.transform="";return;}
    var sheet=doc.querySelector(".sheet");if(!sheet)return;
    var s=sheet.getBoundingClientRect();
    /* Vast tegen de linkerrand, op dezelfde plek als de zijbalk op de subpagina's (eigenaar 25 november);
       centreer het menu bij voldoende hoogte, houd het bij lage schermen bovenaan. */
    paneel.style.left=RAIL_LINKS+"px";
    var boven=root.innerHeight<=960?10:Math.max(RAIL_BOVEN,(root.innerHeight-paneel.offsetHeight)/2);
    paneel.style.top=boven+"px";
    var over=boven+paneel.offsetHeight+RAIL_ONDER-s.bottom;
    paneel.style.transform=over>0?"translateY("+(-Math.ceil(over))+"px)":"";
  }
  function plan(){if(!gepland){gepland=true;(root.requestAnimationFrame||setTimeout)(plaats);}}
  var groepen=Array.prototype.slice.call(menu.querySelectorAll(".wiw-menu-groep"));
  /* Zijbalk "Snel naar" (K2, eigenaar 24 november): alle groepen uitgeklapt, dus
     zonder name-attribuut (anders houdt de browser er maar één open). */
  function zetModus(){
    if(rail()){
      html.classList.add("wiw-menu-rail");menu.open=true;
      groepen.forEach(function(g){g.removeAttribute("name");g.open=true;});
    }else if(html.classList.contains("wiw-menu-rail")){
      html.classList.remove("wiw-menu-rail");menu.open=false;
      groepen.forEach(function(g){g.open=false;g.setAttribute("name","wiw-menu-groep");});
    }
    plaats();
  }
  groepen.forEach(function(g){
    g.addEventListener("toggle",function(){
      if(g.open&&!rail())groepen.forEach(function(o){if(o!==g&&o.open)o.open=false;});
      plan();
    });
  });
  if(knop)knop.addEventListener("click",function(e){if(rail())e.preventDefault();});
  doc.addEventListener("keydown",function(e){
    if(e.key!=="Escape"&&e.key!=="Esc")return;
    if(menu.open&&!rail()){menu.open=false;if(knop)knop.focus();return;}
    var a=doc.activeElement,g=rail()&&a&&a.closest?a.closest(".wiw-menu-groep"):null;
    if(g&&g.open){g.open=false;var k=g.querySelector("summary");if(k)k.focus();}
  });
  doc.addEventListener("click",function(e){
    if(!menu.open||rail())return;
    var t=e.target;
    if(!menu.contains(t)){menu.open=false;return;}
    var a=t&&t.closest?t.closest("a"):null;
    if(a&&paneel&&paneel.contains(a))menu.open=false;
  });
  root.addEventListener("scroll",plan,{passive:true});
  root.addEventListener("resize",plan,{passive:true});
  if(paneel&&typeof root.ResizeObserver==="function")new root.ResizeObserver(plan).observe(paneel);
  if(mq){if(typeof mq.addEventListener==="function")mq.addEventListener("change",zetModus);else if(typeof mq.addListener==="function")mq.addListener(zetModus);}
  zetModus();
}
if(root.document.readyState==="loading")root.document.addEventListener("DOMContentLoaded",init,{once:true});else init();
})(window);
