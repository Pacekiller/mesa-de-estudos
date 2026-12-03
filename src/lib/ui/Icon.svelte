<script lang="ts">
  const ICO: Record<string, string> = {
    sticky: '<path d="M3 3h10v6l-4 4H3z"/><path d="M13 9H9v4"/>',
    cards: '<rect x="2" y="4.5" width="9" height="9" rx="1.5"/><path d="M5 2.5h8a1 1 0 0 1 1 1v8"/>',
    map: '<circle cx="8" cy="8" r="2"/><circle cx="3" cy="3" r="1.5"/><circle cx="13" cy="4" r="1.5"/><circle cx="12" cy="13" r="1.5"/><path d="M4.1 4.1 6.6 6.6M11.8 5 9.7 6.9M11 11.8 9.4 9.6"/>',
    note: '<path d="M4 2h8a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4z"/><path d="M4 2v12M7 6h4M7 9h4"/>',
    timer: '<circle cx="8" cy="9" r="5"/><path d="M8 6v3l2 1.5M6.5 2h3"/>',
    check: '<rect x="2.5" y="2.5" width="11" height="11" rx="2"/><path d="m5 8 2.2 2.2L11 6"/>',
    book: '<path d="M2 3.5C4 2.5 6 2.5 8 4c2-1.5 4-1.5 6-.5v9c-2-1-4-1-6 .5-2-1.5-4-1.5-6-.5z"/><path d="M8 4v9.5"/>',
    back: '<rect x="2" y="2" width="8" height="8" rx="1"/><path d="M12 6h2v8H6v-2"/>',
    dup: '<rect x="5" y="5" width="9" height="9" rx="1.5"/><path d="M11 5V3a1 1 0 0 0-1-1H3a1 1 0 0 0-1 1v7a1 1 0 0 0 1 1h2"/>',
    x: '<path d="m4 4 8 8M12 4l-8 8"/>',
    max: '<rect x="2.5" y="2.5" width="11" height="11" rx="1.2"/><path d="M2.5 5.5h11"/>',
    restore: '<rect x="2.5" y="5" width="8.5" height="8.5" rx="1.2"/><path d="M5 5V2.5h8.5V11H11"/>',
    repeat: '<path d="M3 7a5 5 0 0 1 9-2.500M13 2v3h-3M13 9a5 5 0 0 1-9 2.500M3 14v-3h3"/>',
    cornell: '<rect x="2.500" y="2" width="11" height="12" rx="1"/><path d="M6 2v8.500M2.500 10.500h11"/>',
    calendar: '<rect x="2" y="3" width="12" height="11" rx="1.500"/><path d="M2 6.500h12M5 1.500v3M11 1.500v3"/>',
    kanban: '<rect x="2" y="2.500" width="3.200" height="11" rx="0.800"/><rect x="6.400" y="2.500" width="3.200" height="7" rx="0.800"/><rect x="10.800" y="2.500" width="3.200" height="9" rx="0.800"/>',
    plug: '<path d="M6 2v3M10 2v3M4 5h8v2.5a4 4 0 0 1-8 0zM8 11.5V14"/>',
    trash: '<path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 8.5h5.8l.6-8.5M6.8 7v4M9.2 7v4"/>',
    image: '<rect x="2" y="2.5" width="12" height="11" rx="1.5"/><circle cx="5.8" cy="6" r="1.2"/><path d="m2.5 12 3.8-3.6 2.4 2.2 2-1.8 2.8 2.7"/>',
    copy: '<rect x="5.5" y="2" width="8.5" height="10" rx="1.5"/><path d="M3.5 5v8.5a1 1 0 0 0 1 1H11"/>',
    tools: '<rect x="2" y="2.5" width="12" height="4.5" rx="1"/><path d="M4.5 4.75h1M7.5 4.75h1M10.5 4.75h1M2.5 10h11M2.5 13h7"/>',
    pdf: '<path d="M4 1.5h5.500L13 5v9a.5.5 0 0 1-.5.5h-8.500a.5.5 0 0 1-.5-.5V2a.5.5 0 0 1 .5-.5z"/><path d="M9.500 1.500V5H13M5.500 8.500h5M5.500 11h3.500"/>',
    pin: '<path d="M5.5 2h5l-.6 4.200L12.500 9h-9L6.100 6.200z"/><path d="M8 9v5"/>',
    stack: '<rect x="2" y="5" width="9" height="9" rx="1"/><path d="M5 5V3h9v9h-3"/>',
    drawer: '<rect x="2" y="2.500" width="12" height="11" rx="1.200"/><path d="M2 8h12M6.500 5.200h3M6.500 10.700h3"/>',
    globe: '<circle cx="8" cy="8" r="2"/><circle cx="3" cy="4" r="1.300"/><circle cx="13" cy="4" r="1.300"/><circle cx="3.500" cy="12.500" r="1.300"/><circle cx="12.500" cy="12.500" r="1.300"/><path d="M4.200 4.800 6.300 6.800M11.800 4.800 9.700 6.800M4.600 11.600 6.400 9.400M11.400 11.600 9.600 9.400" stroke-dasharray="1.500 1.500"/>',
    share: '<circle cx="12" cy="3.500" r="1.800"/><circle cx="4" cy="8" r="1.800"/><circle cx="12" cy="12.500" r="1.800"/><path d="M5.600 7.100 10.400 4.400M5.600 8.900l4.800 2.700"/>',
    menu: '<path d="M2.500 4h11M2.500 8h11M2.500 12h11"/>',
    books: '<rect x="2" y="2.500" width="3" height="11" rx=".5"/><rect x="5.800" y="4" width="3" height="9.500" rx=".5"/><path d="m10 4.600 2.500-.700 2.300 9.100-2.500.700z"/><path d="M2 5h3M5.800 6.200h3"/>',
    calc: '<rect x="3" y="1.500" width="10" height="13" rx="1.500"/><rect x="5" y="3.500" width="6" height="2.500" rx=".5"/><path d="M5.600 8.700h.01M8 8.700h.01M10.400 8.700h.01M5.600 11.500h.01M8 11.500h.01M10.400 11.500h.01" stroke-width="1.800"/>',
    puzzle: '<path d="M2.500 5H5.300a1.400 1.400 0 1 1 2.800 0H11V7.900a1.400 1.400 0 1 1 0 2.800V13.500H8.100a1.400 1.400 0 1 0-2.800 0H2.500V10.700a1.400 1.400 0 1 0 0-2.800z"/>',
    palette: '<path d="M8 1.800a6.200 6.200 0 1 0 0 12.400c1 0 1.500-.6 1.500-1.300 0-.9-.8-1.200-.8-2 0-.7.6-1.200 1.400-1.200h1.700a2.400 2.400 0 0 0 2.400-2.400C14.200 4.300 11.400 1.800 8 1.800z"/><circle cx="4.900" cy="7" r=".9"/><circle cx="7.500" cy="4.400" r=".9"/><circle cx="10.600" cy="5.200" r=".9"/><circle cx="5.100" cy="10.300" r=".9"/>',
    floppy: '<path d="M2.500 2.500h8.700l2.300 2.300v8.700h-11z"/><path d="M5 2.500v3.300h5V2.500M4.800 13.500V9.300h6.400v4.200"/>',
    ext: '<path d="M9.500 2.500H13.500V6.500M13.500 2.500 7.500 8.500"/><path d="M12 9.500V13a.5.5 0 0 1-.5.5H3a.5.5 0 0 1-.5-.5V4.500A.5.5 0 0 1 3 4h3.500"/>',
    edit: '<path d="M10.500 2.500 13.500 5.500 6 13H3v-3z"/><path d="m9 4 3 3"/>',
    desk: '<rect x="2" y="3" width="12" height="8" rx="1.200"/><path d="M5 14h6M8 11v3"/>',
    user: '<circle cx="8" cy="5.5" r="2.5"/><path d="M3 13.5c.6-2.4 2.6-3.5 5-3.5s4.400 1.100 5 3.500"/>'
  };
  let { name }: { name: string } = $props();
</script>

<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">{@html ICO[name] ?? ICO.note}</svg>
