/**
 * dsh-wallpaper — browser Client half (v0.11).
 *
 * Launches a draggable, resizable floating wallpaper library from the DSH
 * sidebar, paints the chosen local Wallpaper Engine project behind DSH at
 * native clarity, tunes four DSH surface regions with full inner-surface token
 * coverage while floating UI stays on original DSH surfaces, derives contrast-checked
 * accent colors from the wallpaper pixels, and mirrors the top-bar fill into
 * the Windows native title bar through the sidebar fill token.
 * Scenes/Web use the locally bundled WebWallGL, videos/images use native media.
 * The plugin itself contacts no external network origin.
 */
window.__ModuleLoader__.load({
  id: 'dsh-wallpaper',
  factory(require) {
    'use strict'

    const React = require('react')
    const h = React.createElement
    const useCallback = React.useCallback
    const useEffect = React.useEffect
    const useMemo = React.useMemo
    const useRef = React.useRef
    const useState = React.useState
    const useSyncExternalStore = React.useSyncExternalStore

    const NS = 'dsh-wallpaper'
    const ROUTES = Object.freeze({
      status: '/dsh-wallpaper/status',
      library: '/dsh-wallpaper/library',
      preview: '/dsh-wallpaper/preview/',
      settings: '/dsh-wallpaper/settings',
      select: '/dsh-wallpaper/select',
      options: '/dsh-wallpaper/wallpaper-options',
      trust: '/dsh-wallpaper/trust',
      remove: '/dsh-wallpaper/remove',
      rescan: '/dsh-wallpaper/rescan',
      vendor: '/dsh-wallpaper/vendor/webwallgl.js?v=3.3.0-0.13.3',
      asset: '/dsh-wallpaper/asset/',
      health: '/dsh-wallpaper/health',
      storageRetry: '/dsh-wallpaper/storage-retry',
    })
    const POLL_MS = 5000
    const REQUEST_TIMEOUT_MS = 15000
    const DEFAULT_OPTIONS = Object.freeze({ color: null, blur: 0, fit: 'cover', zoom: 1, positionX: 50, positionY: 50, paused: false, veilMode: 'inherit', autoVeil: false, dim: 0 })
    const WEBWALL_QUALITY = Object.freeze({ antiAliasing: 'off', particles: 'high', postProcessing: 'high' })
    const PANEL_ID = 'dsh-wallpaper'
    const MAX_SCENE_BYTES = 512 * 1024 * 1024
    const WINDOW_STORAGE_KEY = 'dsh-wallpaper:window-v3'
    const WINDOW_DEFAULT = Object.freeze({ width: 960, height: 680 })
    const WINDOW_MIN = Object.freeze({ width: 480, height: 400 })
    const WINDOW_MARGIN = 8
    const WINDOW_KEEP_X = 96
    const WINDOW_KEEP_Y = 44
    const DEFAULT_TRANSPARENCY = Object.freeze({ topbar: 0.42, sidebar: 0.27, composer: 0, base: 0.47 })
    const REGION_KEYS = Object.freeze(['topbar', 'sidebar', 'composer', 'base'])
    const REGION_COLORS = Object.freeze({
      topbar: Object.freeze({ light: Object.freeze([249, 250, 251]), dark: Object.freeze([27, 27, 28]) }),
      sidebar: Object.freeze({ light: Object.freeze([249, 250, 251]), dark: Object.freeze([27, 27, 28]) }),
      composer: Object.freeze({ light: Object.freeze([255, 255, 255]), dark: Object.freeze([44, 44, 46]) }),
      base: Object.freeze({ light: Object.freeze([255, 255, 255]), dark: Object.freeze([21, 21, 23]) }),
    })
    // Original DSH 0.4.0-alpha.1 surface fills. Each entry is [r, g, b, alpha?]
    // for the light and dark palettes. Full-coverage transparency scales the
    // alpha of every surface token in one place, so inner controls no longer
    // stay opaque individually.
    const SURFACE_TOKENS = Object.freeze({
      '--dsw-alias-bg-base': { light: [255, 255, 255], dark: [21, 21, 23] },
      '--dsw-alias-bg-layer-1': { light: [255, 255, 255], dark: [35, 35, 36] },
      '--dsw-alias-bg-layer-2': { light: [255, 255, 255], dark: [44, 44, 46] },
      '--dsw-alias-bg-layer-3': { light: [255, 255, 255], dark: [53, 54, 56] },
      '--dsw-alias-bg-overlay': { light: [233, 236, 242], dark: [97, 102, 107] },
      '--dsw-alias-bg-module-platform': { light: [245, 246, 247], dark: [53, 54, 56] },
      '--dsw-alias-bg-multi-select': { light: [245, 246, 247], dark: [33, 33, 35] },
      '--dsw-alias-bg-document-preview': { light: [235, 238, 242], dark: [21, 21, 23] },
      '--dsw-alias-card-fill': { light: [250, 250, 250], dark: [33, 33, 35] },
      '--dsw-alias-card-fill-hover': { light: [245, 245, 245], dark: [41, 41, 41] },
      '--dsw-alias-card-tile-fill': { light: [255, 255, 255, 0.5], dark: [255, 255, 255, 0.05] },
      '--dsw-alias-settings-card-fill': { light: [255, 255, 255], dark: [44, 44, 46] },
      '--dsw-alias-button-elevated-fill': { light: [255, 255, 255], dark: [67, 69, 74] },
      '--dsw-alias-button-floating-fill': { light: [255, 255, 255], dark: [44, 44, 46] },
      '--dsw-alias-button-floating-hover': { light: [241, 243, 245], dark: [53, 54, 56] },
      '--dsw-alias-button-ghost-active-fill': { light: [235, 238, 242], dark: [67, 69, 74] },
      '--dsw-alias-button-ghost-active-hover': { light: [233, 236, 242], dark: [97, 102, 107] },
      '--dsw-alias-button-tool-bar-fill': { light: [84, 85, 87, 0.5], dark: [84, 85, 87, 0.5] },
      '--dsw-alias-button-tool-bar-hover': { light: [84, 85, 87, 0.6], dark: [84, 85, 87, 0.6] },
      '--dsw-alias-appearance-selected-fill': { light: [235, 238, 242], dark: [67, 69, 74] },
      '--dsw-alias-interactive-bg-hover-solid': { light: [241, 243, 245], dark: [53, 54, 56] },
      '--dsw-specific-bubble': { light: [237, 243, 254], dark: [44, 44, 46] },
      '--dsw-alias-markdown-citation': { light: [235, 238, 242], dark: [53, 54, 56] },
      '--dsw-alias-markdown-code-block': { light: [250, 250, 250], dark: [27, 27, 28] },
      '--dsw-alias-markdown-code-block-banner': { light: [249, 250, 251], dark: [44, 44, 46] },
      '--dsw-alias-markdown-code-segment-selected': { light: [255, 255, 255], dark: [53, 54, 56] },
      '--dsw-alias-markdown-code-segment-unselected': { light: [241, 243, 245], dark: [27, 27, 28] },
      '--dsw-alias-markdown-inline-code': { light: [250, 250, 250], dark: [41, 41, 41] },
      '--dsw-alias-markdown-placeholder': { light: [245, 246, 247], dark: [44, 44, 46] },
      '--dsw-alias-markdown-tag': { light: [241, 243, 245], dark: [44, 44, 46] },
      '--dsw-alias-turn-trigger-bg': { light: [250, 250, 250], dark: [255, 255, 255, 0.08] },
      '--dsw-alias-turn-trigger-bg-hover': { light: [38, 49, 72, 0.06], dark: [255, 255, 255, 0.14] },
      '--dsw-specific-input-major': { light: [255, 255, 255], dark: [44, 44, 46] },
      '--dsw-specific-selector': { light: [245, 246, 247], dark: [53, 54, 56] },
      '--dsw-specific-menu': { light: [252, 253, 254, 0.7], dark: [48, 49, 54, 0.64] },
      '--dsw-menu-surface-fill': { light: [252, 253, 254, 0.7], dark: [48, 49, 54, 0.64] },
      '--dsw-alias-menu-group-header-fill': { light: [248, 249, 250, 0.94], dark: [48, 49, 54, 0.94] },
      '--dsw-alias-hovercard-bg': { light: [44, 44, 46], dark: [44, 44, 46] },
      '--dsw-alias-toast-bg': { light: [53, 54, 56], dark: [67, 69, 74] },
      '--dsw-alias-tooltip-bg': { light: [44, 44, 46], dark: [67, 69, 74] },
      '--dsw-specific-sidebar-fill': { light: [249, 250, 251], dark: [27, 27, 28] },
      '--dsw-specific-sidebar-nav-item-active': { light: [235, 238, 242], dark: [67, 69, 74] },
      '--dsw-specific-sidebar-nav-item-active-accent': { light: [228, 237, 253], dark: [53, 54, 56] },
    })
    const OVERLAY_TOKENS = new Set([
      '--dsw-alias-bg-overlay', '--dsw-specific-menu', '--dsw-menu-surface-fill',
      '--dsw-alias-menu-group-header-fill', '--dsw-alias-hovercard-bg',
      '--dsw-alias-toast-bg', '--dsw-alias-tooltip-bg',
    ])
    const ACCENT_TEXT = Object.freeze({ light: Object.freeze([255, 255, 255]), dark: Object.freeze([53, 54, 56]) })
    const ACCENT_BASE = Object.freeze({ light: Object.freeze([255, 255, 255]), dark: Object.freeze([21, 21, 23]) })
    const DARK_STRIP = '#151517'
    const LIGHT_STRIP = '#f9fafb'

    const en = {
      'section.title': 'Wallpaper',
      'type.scene': 'Scene', 'type.video': 'Video', 'type.web': 'Web', 'type.image': 'Image', 'type.application': 'Application', 'type.unknown': 'Unknown',
      'library.title': 'Wallpaper library', 'library.search': 'Search wallpapers', 'library.sort': 'Sort wallpapers', 'library.sort.name': 'Name', 'library.sort.recent': 'Recently subscribed',
      'library.open': 'Open wallpaper library', 'library.close': 'Close library',
      'library.landing.current': 'Current wallpaper',
      'library.landing.hint': 'Search and choose local wallpapers in the large library view. Pause, blur, color and alignment are adjusted for each wallpaper in its details.',
      'library.count': '{count} wallpapers', 'library.loading': 'Scanning local wallpapers…', 'library.none': 'No downloaded Wallpaper Engine wallpapers were found.',
      'library.no-match': 'No wallpapers match the search.', 'library.load-error': 'The library could not be loaded: {message}', 'library.retry': 'Retry',
      'library.rescan': 'Rescan', 'library.settings': 'Settings', 'library.select': 'Select', 'library.current': 'Current: {title}', 'library.no-current': 'No wallpaper background is shown',
      'library.unsupported': 'Wallpaper Engine local wallpapers are only available on Windows.', 'library.paths': 'No wallpaper folder was found. Add a Steam folder or an extra folder in Settings.',
      'library.rescan-ok': 'Library rescanned: {count} wallpapers', 'library.rescan-failed': 'Rescan failed: {message}', 'library.apply': 'Use as background', 'library.applied': 'Current background',
      'library.all-hidden': 'All wallpapers in this library were removed locally. Click Rescan to find them again.',
      'library.hidden-count': ' · {count} removed', 'library.window-hint': 'Drag the header to move (also past the window edge) · double-click to reset',
      'library.remove': 'Remove from library', 'library.remove.title': 'Remove this wallpaper from the library?',
      'library.remove.body': 'Only this plugin’s list is affected. Nothing in Wallpaper Engine or on disk is deleted. A manual Rescan brings it back.',
      'library.remove.confirm': 'Remove', 'library.remove.cancel': 'Cancel',
      'library.removed': 'Removed from the library. Wallpaper Engine is unchanged; Rescan restores it.',
      'library.remove-failed': 'Could not remove: {message}',
      'selection.check': 'Select wallpaper: {title}', 'selection.selected': 'Selected: {count}', 'selection.selectAll': 'Select all', 'selection.unselectAll': 'Deselect all',
      'selection.cancel': 'Cancel', 'selection.rotation': 'Rotation', 'selection.delete': 'Delete',
      'selection.emptyRotation': 'Choose at least one wallpaper before setting up rotation.',
      'selection.remove.title': 'Remove {count} selected wallpapers from the library?',
      'selection.remove.confirm': 'Remove {count}',
      'selection.removed': 'Removed {count} wallpapers from the library. Wallpaper Engine is unchanged; Rescan restores them.',
      'library.detail.type': 'Type', 'library.detail.rating': 'Rating', 'library.detail.id': 'Workshop ID', 'library.detail.subscribed': 'Subscribed', 'library.detail.description': 'Description',
      'rotation.badge': 'Rotation', 'rotation.saved': 'Rotation list replaced ({count} wallpapers)',
      'color.label': 'Wallpaper color', 'color.follow': 'Follows Wallpaper Engine', 'color.custom': 'Custom color', 'color.reset': 'Reset to Wallpaper Engine', 'color.waiting': 'No color declared by this wallpaper',
      'blur.label': 'Wallpaper blur', 'fit.label': 'Alignment', 'fit.cover': 'Cover (fill, crop)', 'fit.contain': 'Fit (show all)', 'fit.stretch': 'Stretch', 'fit.zoom': 'Zoom', 'fit.position': 'Free position',
      'fit.zoom-level': 'Zoom', 'fit.positionX': 'Horizontal position', 'fit.positionY': 'Vertical position', 'fit.reset': 'Reset alignment', 'fit.position-hint': 'Increase the zoom and use the sliders to move the wallpaper.',
      'detail.paused': 'Pause animated wallpaper', 'detail.paused.hint': 'Applies only to this wallpaper. Pausing keeps the current still frame.',
      'detail.scripts': 'Allow scene scripts (time sync / interaction)',
      'detail.scripts.hint': 'Off by default. Scene scripts run in the DSH page context with a variable-shadowing layer, not a strong sandbox. Grant only wallpapers you trust; the grant expires when the wallpaper content changes. Pausing still freezes the wallpaper and resumes at the real time.',
      'detail.trust.sceneOn': 'Scripts authorized', 'detail.trust.sceneOff': 'Scripts not authorized · static scene', 'detail.trust.stale': 'Content updated · authorization expired',
      'detail.web.scripts': 'Allow Web scripts', 'detail.web.scripts.hint': 'Web wallpapers stay as static previews until scripts are explicitly allowed for this wallpaper. The grant is tied to the current content version.',
      'detail.web.network': 'Allow Web network access', 'detail.web.network.hint': 'Off by default even after scripts are allowed: the page is restricted to local wallpaper resources. Enable only if this trusted wallpaper needs external resources or third-party APIs.',
      'detail.web.trusted': 'Web scripts authorized', 'detail.web.untrusted': 'Web scripts not authorized · static preview',
      'webIssue.web-files-limit': 'Scripts unavailable: this Web wallpaper has too many files to validate safely. A static preview remains available.',
      'webIssue.web-executable-too-large': 'Scripts unavailable: this Web wallpaper has too much code to validate safely. A static preview remains available.',
      'webIssue.web-layout-unsupported': 'Scripts unavailable: this Web wallpaper contains linked or unsupported entries. A static preview remains available.',
      'webIssue.web-entries-limit': 'Scripts unavailable: this Web wallpaper contains too many folders or entries to validate safely. A static preview remains available.',
      'webIssue.web-depth-limit': 'Scripts unavailable: this Web wallpaper is nested too deeply to validate safely. A static preview remains available.',
      'webIssue.web-unreadable': 'Scripts unavailable: this Web wallpaper could not be validated safely. A static preview remains available.',
      'trust.revoke': 'Revoke', 'trust.revokeNetwork': 'Revoke network', 'trust.cancel': 'Cancel',
      'trust.confirm.scripts.scene': 'Allow this wallpaper to run Scene scripts? They execute in the DSH page context with only a variable-shadowing layer, not a strong sandbox. Grant only sources you trust. The grant is bound to the current content version and expires when the wallpaper updates.',
      'trust.confirm.scripts.web': 'Allow this wallpaper to run Web scripts? Scripts stay off by default. Network access remains blocked unless you grant it separately. The grant is bound to the current content version and expires when the wallpaper updates.',
      'trust.confirm.network.web': 'Allow this Web wallpaper to access external networks, remote resources and third-party APIs? Only grant this to wallpapers you trust.',
      'trust.confirm.grant': 'Allow',
      'trust.title': 'Trust and scripts', 'trust.summary': '{count} authorized wallpaper(s)',
      'trust.empty': 'No wallpaper has script access. Scene scripts and Web scripts stay off until you explicitly allow them in a wallpaper’s details.',
      'trust.listHint': 'Grants are tied to wallpaper content. If the wallpaper updates, the grant expires and must be confirmed again. Appearance presets never carry trust.',
      'trust.current': 'Current', 'trust.stale': 'Content updated · re-confirm', 'trust.missing': 'Not currently in library',
      'trust.revokeAll': 'Revoke all scripts',
      'trust.contentChanged': 'This wallpaper changed. Refresh the library and confirm the new content again.',
      'detail.veil': 'Veil and readability', 'detail.veilMode': 'Veil source',
      'detail.veil.inherit': 'Follow global defaults', 'detail.veil.custom': 'Custom for this wallpaper',
      'detail.veil.reset': 'Follow global again', 'detail.veil.customHint': 'Only this wallpaper uses these values. Changing the global defaults will not affect it.',
      'detail.reset-look': 'Reset appearance',
      'setting.title': 'Wallpaper settings', 'setting.close': 'Close', 'setting.enabled': 'Show wallpaper background',
      'state.on': 'on', 'state.off': 'off',
      'setting.storage.unreadable': 'The state file could not be read ({code}); the original file was left untouched.',
      'setting.storage.quarantined': 'The unreadable state file was set aside as {file}.',
      'setting.currentMissing': 'The current wallpaper {id} is no longer in the library. Repair the folder and rescan, or clear the invalid selection.',
      'setting.clearInvalid': 'Clear invalid selection',
      'setting.rotation.enabled': 'Turn periodic rotation on', 'setting.rotation.empty': 'Click Select in the library, choose wallpapers, then click Rotation.',
      'setting.rotation.interval': 'Rotation interval', 'setting.interval.invalid': 'Use 30 seconds to 24 hours.', 'setting.rotation.order': 'Rotation order',
      'setting.rotation.random': 'Random', 'setting.rotation.sequential': 'Sequential', 'setting.rotation.hint': 'Use Select in the library, choose wallpapers, then click Rotation to replace this list.',
      'setting.rotateOnStartup': 'Rotate once on startup', 'setting.accent': 'Theme color follows wallpaper', 'setting.accent.hint': 'Samples dominant colors from the current wallpaper pixels and applies contrast-checked DSH accent colors; falls back to the default theme color when no safe accent exists. Manual wallpaper color still overrides it.',
      'setting.appearancePreset': 'Appearance preset', 'setting.mode.wallpaper': 'Wallpaper only', 'setting.mode.full': 'Full theme',
      'setting.mode.wallpaperHint': 'DSH official colors stay untouched. Transparency, veil and wallpaper clarity are kept as they are.',
      'setting.mode.fullHint': 'Samples actual wallpaper pixels and applies coordinated, contrast-checked accent colors. Transparency, veil and clarity are unchanged.',
      'setting.autoVeil.global': 'These are the defaults for wallpapers set to “Follow global defaults”. Wallpapers with custom veil settings are unaffected.',
      'setting.autoVeil': 'Default auto readability veil', 'setting.autoVeil.hint': 'Off by default to keep the wallpaper close to its desktop look. Turn on to add a luminance-based veil behind DSH text.',
      'setting.dim': 'Default extra veil strength', 'setting.dim.hint': 'Manual veil from 0 to 90%. Leave at 0 for the clearest wallpaper; when auto veil is on, the larger of the manual and automatic values is used.',
      'setting.transparency': 'Interface transparency',
      'setting.transparency.hint': 'Adjusts main-page backgrounds only; text, icons and controls stay opaque. All inner surfaces follow their region. 0% restores the opaque DSH surface, 100% is fully transparent. Floating menus, dialogs, popups, tooltips and toasts always keep the original DSH theme surfaces and are not affected. Top bar also drives the native Windows title bar.',
      'setting.transparency.topbar': 'Top bar', 'setting.transparency.sidebar': 'Sidebar',
      'setting.transparency.composer': 'Message box', 'setting.transparency.base': 'Remaining background',
      'setting.paths': 'Wallpaper locations', 'setting.paths.summary': 'Detected {count} wallpapers from {sources} sources', 'setting.paths.we': 'Wallpaper Engine {version}',
      'setting.steam': 'Steam folder', 'setting.steam.placeholder': 'Detected automatically; fill in only when needed', 'setting.browse': 'Browse', 'setting.clear': 'Clear',
      'setting.extra': 'Extra wallpaper folders', 'setting.add-folder': 'Add folder', 'setting.remove': 'Remove', 'setting.manual-path': 'Enter the folder path:',
      'setting.saved': 'Saved', 'setting.failed': 'Could not save: {message}', 'setting.rotation-enabled-failed': 'Could not update rotation: {message}',
      'unit.seconds': 'seconds', 'unit.minutes': 'minutes', 'unit.hours': 'hours',
      'bg.loading': 'Loading wallpaper…', 'bg.fallback': 'Live rendering failed; showing the preview instead: {reason}', 'bg.preview': 'Preview image (live rendering unavailable)',
      'bg.reason.web-no-trust': 'Web scripts are not authorized for this wallpaper; showing the static preview.',
      'bg.reason.web-stale': 'The Web wallpaper content changed; its script authorization expired. Showing the static preview.',
      'bg.reason.scene-too-large': 'scene.pkg exceeds the 512 MiB limit; showing the preview.',
      'bg.reason.video': 'The video could not be decoded; showing the preview.',
      'bg.reason.image': 'The image could not be loaded; showing the preview.',
      'bg.reason.mount': 'The live Web renderer could not be mounted; showing the preview.',
      'library.resize': 'Resize wallpaper library',
      'library.status-error': 'The wallpaper service could not be reached or its state could not be read.', 'library.storage-retry': 'Retry reading state',
      'library.storage.retry': 'Retry', 'library.storage.generic': 'State is unavailable ({code}). The existing state file was left untouched.',
      'library.storage.newer-state-version': 'The state file was written by a newer plugin version. Update the plugin; the file was left untouched.',
      'library.storage.invalid-state': 'The state file is invalid and was left untouched.', 'library.storage.quarantine-failed': 'A damaged state file could not be isolated, so writing is disabled.',
      'library.storage.EBUSY': 'The state file is temporarily locked by another process.', 'library.storage.EACCES': 'Permission to read the state file was denied.', 'library.storage.EPERM': 'Permission to read the state file was denied.', 'library.storage.read-failed': 'The state file could not be read right now.',
      'library.preview.off': 'Scripts are off for this Web wallpaper. Showing its static preview.',
      'library.note.no-steam-root': 'No Steam library folder was found. Set the Steam folder in Settings or add an extra wallpaper folder.',
      'library.note.no-workshop-dir': 'The Wallpaper Engine workshop folder was not found. Check the Wallpaper Engine installation or add its wallpaper folder explicitly.',
      'library.note.we-not-installed': 'A local Wallpaper Engine installation was not detected; external workshop sources may still be available.',
      'library.note.extra-folder-missing': 'One or more extra wallpaper folders no longer exist or cannot be accessed.',
      'library.note.subscription-list-missing': 'No subscribed-workshop list was found; local project folders may be listed instead.',
      'library.source.workshop': 'Workshop source', 'library.source.extra': 'Extra folder', 'library.source.we-projects': 'Wallpaper Engine local projects',
      'library.source-error': 'Source error ({kind}): {code}',
      'library.rescan-partial': 'Rescan finished with warnings: {count} wallpapers · {message}',
      'error.content-changed': 'The wallpaper changed. Refresh the library and confirm the new content again.',
      'error.expected-rev-required': 'The content revision was not confirmed. Reopen the confirmation dialog.',
      'error.unknown-wallpaper': 'The wallpaper is not in the library. Refresh the library and try again.',
      'error.empty-rotation-list': 'Choose at least one wallpaper before enabling rotation.',
      'error.scripts-not-authorized': 'Web scripts are not authorized for this wallpaper. Grant scripts and confirm the current content first.',
      'error.asset-too-large': 'This Web wallpaper document is too large to load safely.',
      'error.scripts-required': 'Allow scripts before allowing network access.', 'error.trust-limit': 'The authorized wallpaper limit was reached.',
      'error.rotation-limit': 'The rotation list limit was reached.', 'error.hidden-limit': 'The removed-wallpaper limit was reached.', 'error.override-limit': 'The per-wallpaper appearance limit was reached.',
      'error.state-unavailable': 'State is unavailable; the existing file was left untouched.',
      'error.state-load-error': 'State cannot be saved because the existing file could not be read.',
      'error.forbidden': 'Only the local owner can use this wallpaper feature.', 'error.bad-request': 'The request was invalid.',
      'error.method-not-allowed': 'The request method is not supported.', 'error.payload-too-large': 'The request was too large.',
      'error.not-found': 'The requested wallpaper or file was not found.', 'error.no-runtime': 'This wallpaper has no executable content.',
      'error.web-files-limit': 'This Web wallpaper exceeds the validation limits; scripts are unavailable.', 'error.web-executable-too-large': 'This Web wallpaper has too much code to validate; scripts are unavailable.',
      'error.web-layout-unsupported': 'This Web wallpaper has unsupported linked entries; scripts are unavailable.', 'error.web-entries-limit': 'This Web wallpaper has too many folders or entries; scripts are unavailable.',
      'error.web-depth-limit': 'This Web wallpaper is nested too deeply; scripts are unavailable.', 'error.web-unreadable': 'This Web wallpaper could not be validated; scripts are unavailable.',
      'error.internal-error': 'The wallpaper service encountered an internal error.', 'error.too-large': 'The file is too large.',
      'error.timeout': 'The request timed out. Try again.', 'error.network': 'The wallpaper service could not be reached. Check the local connection and try again.',
      'error.unknown': 'An unknown error occurred. Try again.',
    }
    const zh = {
      'section.title': '壁纸',
      'type.scene': '场景', 'type.video': '视频', 'type.web': '网页', 'type.image': '图片', 'type.application': '应用', 'type.unknown': '未知',
      'library.title': '壁纸库', 'library.search': '搜索壁纸', 'library.sort': '壁纸排序', 'library.sort.name': '名称', 'library.sort.recent': '最近订阅',
      'library.open': '打开壁纸库', 'library.close': '关闭壁纸库',
      'library.landing.current': '当前壁纸',
      'library.landing.hint': '在独立的大壁纸库中搜索、预览和选择壁纸；暂停、壁纸色、对齐和模糊都在单张壁纸详情中调整。',
      'library.count': '共 {count} 张', 'library.loading': '正在扫描本地壁纸…', 'library.none': '没有找到 Wallpaper Engine 已下载的壁纸。',
      'library.no-match': '没有符合搜索的壁纸。', 'library.load-error': '壁纸库加载失败：{message}', 'library.retry': '重试',
      'library.rescan': '重新扫描', 'library.settings': '设置', 'library.select': '选择', 'library.current': '当前：{title}', 'library.no-current': '尚未显示壁纸背景',
      'library.unsupported': '本地 Wallpaper Engine 壁纸仅支持 Windows。', 'library.paths': '没有找到壁纸文件夹，请在设置里填写 Steam 目录或添加额外文件夹。',
      'library.rescan-ok': '已重新扫描：{count} 张壁纸', 'library.rescan-failed': '重新扫描失败：{message}', 'library.apply': '设为背景', 'library.applied': '当前背景',
      'library.all-hidden': '壁纸库里的壁纸已被移除；点「重新扫描」可以重新找回。',
      'library.hidden-count': ' · 已移除 {count} 张', 'library.window-hint': '按住标题栏拖动（可拖出窗口边缘） · 双击标题栏复位',
      'library.remove': '从壁纸库移除', 'library.remove.title': '从壁纸库移除此壁纸？',
      'library.remove.body': '只影响本插件的列表，不会删除 Wallpaper Engine 或磁盘上的任何文件；手动「重新扫描」可重新找回。',
      'library.remove.confirm': '移除', 'library.remove.cancel': '取消',
      'library.removed': '已从壁纸库移除，不影响 Wallpaper Engine；重新扫描可恢复。',
      'library.remove-failed': '移除失败：{message}',
      'selection.check': '选择壁纸：{title}', 'selection.selected': '已选 {count} 张', 'selection.selectAll': '全选', 'selection.unselectAll': '取消全选',
      'selection.cancel': '取消', 'selection.rotation': '轮询', 'selection.delete': '删除',
      'selection.emptyRotation': '请先至少勾选一张壁纸再设置轮询。',
      'selection.remove.title': '从壁纸库移除选中的 {count} 张壁纸？',
      'selection.remove.confirm': '移除 {count} 张',
      'selection.removed': '已从壁纸库移除 {count} 张，不影响 Wallpaper Engine；重新扫描可恢复。',
      'library.detail.type': '类型', 'library.detail.rating': '分级', 'library.detail.id': '创意工坊 ID', 'library.detail.subscribed': '订阅时间', 'library.detail.description': '描述',
      'rotation.badge': '轮询', 'rotation.saved': '已替换轮询列表（{count} 张）',
      'color.label': '壁纸色', 'color.follow': '跟随 Wallpaper Engine', 'color.custom': '手动颜色', 'color.reset': '恢复跟随 Wallpaper Engine', 'color.waiting': '此壁纸没有声明壁纸色',
      'blur.label': '壁纸模糊', 'fit.label': '对齐方式', 'fit.cover': '填充（等比铺满，裁切边缘）', 'fit.contain': '适应（完整显示）', 'fit.stretch': '拉伸', 'fit.zoom': '缩放', 'fit.position': '自由位置',
      'fit.zoom-level': '缩放', 'fit.positionX': '水平位置', 'fit.positionY': '垂直位置', 'fit.reset': '恢复对齐默认', 'fit.position-hint': '调大缩放后，可拖动下面的位置滑杆移动壁纸。',
      'detail.paused': '暂停动态壁纸', 'detail.paused.hint': '仅对这张壁纸生效；暂停后保留当前静帧。',
      'detail.scripts': '允许场景脚本（时间同步/互动）',
      'detail.scripts.hint': '默认关闭。Scene 脚本在 DSH 页面环境中通过变量遮蔽层运行，并非强隔离；请仅对信任的壁纸授权。授权绑定当前内容版本，壁纸更新后失效。暂停时仍冻结壁纸，恢复后跳到当前真实时间。',
      'detail.trust.sceneOn': '脚本已授权', 'detail.trust.sceneOff': '脚本未授权 · 显示静帧', 'detail.trust.stale': '内容已更新 · 授权已失效',
      'detail.web.scripts': '允许网页脚本', 'detail.web.scripts.hint': '网页壁纸默认只显示静态预览；手动授权后才运行页面脚本。授权绑定当前内容版本，更新后需重新确认。',
      'detail.web.network': '允许网页联网', 'detail.web.network.hint': '即使已授权脚本，默认仍只允许访问本地壁纸资源。仅在信任的网页壁纸确实需要外部资源或第三方接口时开启。',
      'detail.web.trusted': '网页脚本已授权', 'detail.web.untrusted': '网页脚本未授权 · 静态预览',
      'webIssue.web-files-limit': '此网页壁纸文件数量超过可安全校验的上限，暂不可授权脚本；仍可使用静态预览。',
      'webIssue.web-executable-too-large': '此网页壁纸的代码文件总大小超过可安全校验的上限，暂不可授权脚本；仍可使用静态预览。',
      'webIssue.web-layout-unsupported': '此网页壁纸包含链接项或不支持的条目，暂不可授权脚本；仍可使用静态预览。',
      'webIssue.web-entries-limit': '此网页壁纸的文件夹或条目数量超过可安全校验的上限，暂不可授权脚本；仍可使用静态预览。',
      'webIssue.web-depth-limit': '此网页壁纸的目录嵌套过深，暂不可授权脚本；仍可使用静态预览。',
      'webIssue.web-unreadable': '此网页壁纸暂时无法通过安全校验，暂不可授权脚本；仍可使用静态预览。',
      'trust.revoke': '撤销授权', 'trust.revokeNetwork': '撤销联网', 'trust.cancel': '取消',
      'trust.confirm.scripts.scene': '允许此壁纸运行脚本？Scene 脚本会在 DSH 页面环境中执行，仅靠变量遮蔽，并非强隔离；请只对信任的来源授权。授权绑定当前内容版本，壁纸更新后失效。',
      'trust.confirm.scripts.web': '允许此壁纸运行网页脚本？网页脚本默认关闭；即使授权，外部联网仍需单独开启。授权绑定当前内容版本，壁纸更新后失效。',
      'trust.confirm.network.web': '允许此网页壁纸访问外部网络、加载远程资源或调用第三方接口？请仅对信任的壁纸开启。',
      'trust.confirm.grant': '确认授权',
      'trust.title': '信任与脚本', 'trust.summary': '已授权 {count} 张壁纸',
      'trust.empty': '当前没有任何壁纸获得脚本授权。Scene 脚本与网页脚本都保持关闭，直到你在单张壁纸详情中明确允许。',
      'trust.listHint': '授权绑定壁纸内容；壁纸更新后授权失效，需要重新确认。外观预设不会携带信任，旧版 allowScripts 不会自动升级为授权。',
      'trust.current': '当前', 'trust.stale': '内容已更新 · 需重新确认', 'trust.missing': '当前不在壁纸库中',
      'trust.revokeAll': '撤销全部脚本授权',
      'trust.contentChanged': '此壁纸内容已更新，请刷新壁纸库后重新查看并确认新内容。',
      'detail.veil': '遮罩与可读性', 'detail.veilMode': '遮罩来源',
      'detail.veil.inherit': '跟随全局默认', 'detail.veil.custom': '仅此壁纸单独设置',
      'detail.veil.reset': '恢复跟随全局', 'detail.veil.customHint': '仅此壁纸使用下面两项；修改全局默认值不会影响它。',
      'detail.reset-look': '恢复默认外观',
      'setting.title': '壁纸设置', 'setting.close': '关闭', 'setting.enabled': '显示壁纸背景',
      'state.on': '开', 'state.off': '关',
      'setting.storage.unreadable': '状态文件读取异常（{code}），已保护原文件不被覆盖。',
      'setting.storage.quarantined': '未读取的状态文件已隔离为 {file}。',
      'setting.currentMissing': '当前壁纸 {id} 已不在壁纸库中；背景暂不可用。可修复路径后重新扫描，或清除失效选择。',
      'setting.clearInvalid': '清除失效选择',
      'setting.rotation.enabled': '开启定时轮询', 'setting.rotation.empty': '请先在壁纸库点「选择」勾选壁纸，再点「轮询」保存列表。',
      'setting.rotation.interval': '轮询间隔', 'setting.interval.invalid': '请输入 30 秒到 24 小时之间的时间。', 'setting.rotation.order': '轮询顺序',
      'setting.rotation.random': '随机', 'setting.rotation.sequential': '顺序', 'setting.rotation.hint': '在壁纸库点「选择」勾选壁纸，再点「轮询」即可替换当前轮询列表。',
      'setting.rotateOnStartup': '启动时轮询一次', 'setting.accent': '主题跟随壁纸', 'setting.accent.hint': '从当前壁纸画面提取主色，并在对比度约束内生成 DSH 强调色；没有安全取色时回退默认主题色。壁纸详情里的手动颜色仍然优先。',
      'setting.appearancePreset': '外观预设', 'setting.mode.wallpaper': '仅壁纸', 'setting.mode.full': '完整主题',
      'setting.mode.wallpaperHint': '保持 DSH 官方颜色不变；透明度、遮罩与壁纸清晰度维持当前设置。',
      'setting.mode.fullHint': '从当前壁纸实际画面取色，应用整套经过对比度约束的协调强调色；透明度、遮罩与清晰度不变。',
      'setting.autoVeil.global': '这里控制“跟随全局默认”的壁纸；已单独设置遮罩的壁纸不受影响。',
      'setting.autoVeil': '默认自动可读性遮罩', 'setting.autoVeil.hint': '默认关闭以保持壁纸接近桌面原貌；开启后按壁纸亮度在 DSH 文字后自动加遮罩。',
      'setting.dim': '默认额外遮罩强度', 'setting.dim.hint': '手动遮罩 0–90%。默认 0 最清晰；开启自动可读性遮罩时取手动与自动值中的较大者。',
      'setting.transparency': '界面透明度',
      'setting.transparency.hint': '只调整主界面背景透明度，文字、图标和控件保持不透明；各区域内的表面跟随对应区域。0% 为该区域原版不透明 DSH 底色，100% 完全透明。浮层菜单、弹窗、提示和通知始终使用 DSH 原版主题表面，不随这些滑杆变化。顶部栏同时驱动 Windows 原生标题栏。',
      'setting.transparency.topbar': '顶部栏', 'setting.transparency.sidebar': '侧边栏',
      'setting.transparency.composer': '会话框（输入框）', 'setting.transparency.base': '其余纯背景',
      'setting.paths': '壁纸地址', 'setting.paths.summary': '自动发现 {sources} 个来源，共 {count} 张壁纸', 'setting.paths.we': 'Wallpaper Engine {version}',
      'setting.steam': 'Steam 目录', 'setting.steam.placeholder': '自动探测；探测不到时再填写', 'setting.browse': '浏览', 'setting.clear': '清除',
      'setting.extra': '额外的壁纸文件夹', 'setting.add-folder': '添加文件夹', 'setting.remove': '移除', 'setting.manual-path': '请输入文件夹路径：',
      'setting.saved': '已保存', 'setting.failed': '保存失败：{message}', 'setting.rotation-enabled-failed': '无法更新轮询：{message}',
      'unit.seconds': '秒', 'unit.minutes': '分钟', 'unit.hours': '小时',
      'bg.loading': '壁纸加载中…', 'bg.fallback': '实时渲染失败，已回退到预览图：{reason}', 'bg.preview': '实时渲染不可用，当前为预览图',
      'bg.reason.web-no-trust': '此网页壁纸的脚本尚未授权，当前仅显示静态预览。',
      'bg.reason.web-stale': '网页壁纸内容已更新，脚本授权已失效，当前仅显示静态预览。',
      'bg.reason.scene-too-large': 'scene.pkg 超过 512 MiB 上限，已回退到预览图。',
      'bg.reason.video': '视频解码失败，已回退到预览图。',
      'bg.reason.image': '图片加载失败，已回退到预览图。',
      'bg.reason.mount': '网页实时渲染器未能挂载，已回退到预览图。',
      'library.resize': '调整壁纸库大小',
      'library.status-error': '壁纸服务暂时无法访问，或状态文件无法读取。', 'library.storage-retry': '重试读取状态',
      'library.storage.retry': '重试', 'library.storage.generic': '状态暂不可用（{code}）；已有状态文件未被改动。',
      'library.storage.newer-state-version': '状态文件由更高版本的插件写入，请升级插件；原文件未被改动。',
      'library.storage.invalid-state': '状态文件格式无效，原文件未被改动。', 'library.storage.quarantine-failed': '损坏的状态文件无法隔离，已停止写入以保护原文件。',
      'library.storage.EBUSY': '状态文件正被其他进程暂时占用。', 'library.storage.EACCES': '读取状态文件的权限被拒绝。', 'library.storage.EPERM': '读取状态文件的权限被拒绝。', 'library.storage.read-failed': '暂时无法读取状态文件。',
      'library.preview.off': '此网页壁纸的脚本未开启，当前显示静态预览。',
      'library.note.no-steam-root': '未找到 Steam 库目录；请在设置中填写 Steam 目录或添加额外壁纸文件夹。',
      'library.note.no-workshop-dir': '未找到 Wallpaper Engine 创意工坊目录；请检查安装位置或显式添加壁纸文件夹。',
      'library.note.we-not-installed': '未检测到本机 Wallpaper Engine 安装；外部创意工坊来源仍可能可用。',
      'library.note.extra-folder-missing': '一个或多个额外壁纸文件夹已不存在或无法访问。',
      'library.note.subscription-list-missing': '未找到已订阅创意工坊清单；当前可能直接列出本地项目文件夹。',
      'library.source.workshop': '创意工坊来源', 'library.source.extra': '额外文件夹', 'library.source.we-projects': 'Wallpaper Engine 本机项目',
      'library.source-error': '来源读取失败（{kind}）：{code}',
      'library.rescan-partial': '重新扫描完成但带有警告：{count} 张壁纸 · {message}',
      'error.content-changed': '壁纸内容已变化，请刷新壁纸库并重新查看、确认新内容。',
      'error.expected-rev-required': '未确认内容版本，请重新打开授权确认框。',
      'error.unknown-wallpaper': '该壁纸不在壁纸库中，请刷新壁纸库后重试。',
      'error.empty-rotation-list': '请先至少选择一张壁纸，再开启轮询。',
      'error.scripts-not-authorized': '此网页壁纸尚未获准运行脚本，请先授权脚本并确认当前内容。',
      'error.asset-too-large': '此网页壁纸文档过大，无法安全加载。',
      'error.scripts-required': '请先允许脚本，再允许网页联网。', 'error.trust-limit': '已达到授权壁纸上限。',
      'error.rotation-limit': '已达到轮询列表上限。', 'error.hidden-limit': '已达到已移除壁纸上限。', 'error.override-limit': '已达到逐张外观设置上限。',
      'error.state-unavailable': '状态暂不可用；已有状态文件未被改动。',
      'error.state-load-error': '原状态文件无法读取，已停止保存以保护原文件。',
      'error.forbidden': '只有本机所有者可以使用此壁纸功能。', 'error.bad-request': '请求内容无效。',
      'error.method-not-allowed': '不支持此请求方法。', 'error.payload-too-large': '请求内容过大。',
      'error.not-found': '找不到请求的壁纸或文件。', 'error.no-runtime': '此壁纸没有可执行内容。',
      'error.web-files-limit': '此网页壁纸超过校验限制，暂不可授权脚本。', 'error.web-executable-too-large': '此网页壁纸的代码文件过大，暂不可授权脚本。',
      'error.web-layout-unsupported': '此网页壁纸包含不支持的链接条目，暂不可授权脚本。', 'error.web-entries-limit': '此网页壁纸的文件夹或条目过多，暂不可授权脚本。',
      'error.web-depth-limit': '此网页壁纸目录嵌套过深，暂不可授权脚本。', 'error.web-unreadable': '此网页壁纸暂时无法通过校验，暂不可授权脚本。',
      'error.internal-error': '壁纸服务发生内部错误。', 'error.too-large': '文件过大。',
      'error.timeout': '请求超时，请重试。', 'error.network': '无法连接本机壁纸服务，请检查本地连接后重试。',
      'error.unknown': '发生未知错误，请重试。',
    }

    // ------------------------------------------------------------------
    // Small stores, API and pure helpers
    // ------------------------------------------------------------------
    function createStore(initial) {
      let state = initial
      const listeners = new Set()
      return {
        get: () => state,
        set(next) { state = typeof next === 'function' ? next(state) : next; for (const listener of [...listeners]) listener() },
        subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener) },
      }
    }
    const useStore = store => useSyncExternalStore(store.subscribe, store.get, store.get)
    const statusStore = createStore(null)
    const healthStore = createStore({ statusError: null, health: null })
    const libraryStore = createStore({ data: null, loading: false, error: null, loaded: false })
    const bgStore = createStore({ loading: false, error: null, fallback: false, kind: null })
    const overlayStore = createStore({ open: false })
    function setLibraryOpen(open) { overlayStore.set({ open: Boolean(open) }) }
    const toastStore = createStore(null)
    let toastTimer = null
    function toast(text, isError = false) {
      toastStore.set({ text, error: isError })
      if (toastTimer) clearTimeout(toastTimer)
      toastTimer = setTimeout(() => { toastStore.set(null); toastTimer = null }, 5000)
    }
    const runtime = { theme: null, timer: null, uiWorkspace: null, layout: null, t: null }

    function errorMessage(error) {
      const raw = error && typeof error === 'object' && 'message' in error ? error.message : error
      const text = typeof raw === 'string' || typeof raw === 'number' ? String(raw).trim() : ''
      if (text.length > 0) return text.slice(0, 220)
      try { const json = JSON.stringify(error); if (json && json !== '{}' && json !== 'null') return json.slice(0, 220) } catch { /* ignore */ }
      const name = error && typeof error === 'object' ? error.name : ''
      return String(name && name !== 'Error' ? name : 'Unknown error').slice(0, 220)
    }
    function localizedError(error, t = runtime.t) {
      const code = error && typeof error === 'object' ? error.code : null
      if (typeof code === 'string' && /^[a-z0-9-]+$/.test(code) && typeof t === 'function') {
        const key = `error.${code}`
        const text = t(key)
        if (text !== key) return text
      }
      if (typeof t === 'function') {
        if (error?.name === 'AbortError') return t('error.timeout')
        if (!code && error instanceof Error && /fetch|network|load failed/i.test(error.message)) return t('error.network')
      }
      const message = errorMessage(error)
      return typeof t === 'function' && message === 'Unknown error' ? t('error.unknown') : message
    }
    async function api(path, { method = 'GET', body, timeoutMs = REQUEST_TIMEOUT_MS } = {}) {
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), timeoutMs)
      try {
        const response = await fetch(path, {
          method,
          credentials: 'same-origin',
          signal: controller.signal,
          headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
          body: body === undefined ? undefined : JSON.stringify(body),
        })
        let data = null
        try { data = await response.json() } catch { /* empty/non-JSON */ }
        if (!response.ok) {
          const error = new Error(data?.error?.message || `HTTP ${response.status}`)
          error.code = data?.error?.code || null
          error.status = response.status
          throw error
        }
        return data
      } finally {
        clearTimeout(timer)
      }
    }
    function previewUrl(item) {
      return `${ROUTES.preview}${encodeURIComponent(item.id)}?rev=${encodeURIComponent(item.previewRev ?? '')}`
    }
    function assetUrl(id, file) {
      const encoded = String(file).replace(/\\/g, '/').split('/').map(encodeURIComponent).join('/')
      return `${ROUTES.asset}${encodeURIComponent(id)}/${encoded}`
    }
    function assetBase(id) {
      return `${new URL(ROUTES.asset, location.origin).href.replace(/\/$/, '')}/${encodeURIComponent(id)}`
    }
    function typeLabel(t, type) {
      const key = `type.${String(type || 'unknown').toLowerCase()}`
      return t(key)
    }
    function splitInterval(seconds) {
      if (seconds % 3600 === 0 && seconds >= 3600) return { amount: seconds / 3600, unit: 'hours' }
      if (seconds % 60 === 0 && seconds >= 60) return { amount: seconds / 60, unit: 'minutes' }
      return { amount: seconds, unit: 'seconds' }
    }
    function toSeconds(amount, unit) {
      const value = Number(amount)
      if (!Number.isFinite(value)) return 0
      return unit === 'hours' ? value * 3600 : unit === 'minutes' ? value * 60 : value
    }
    /** Validate a user-edited interval without turning partial input into a save. */
    function intervalDraft(amount, unit) {
      const raw = String(amount ?? '').trim()
      const value = Number(raw)
      const seconds = toSeconds(value, unit)
      if (raw.length === 0 || !Number.isFinite(value) || seconds < 30 || seconds > 86400) return { valid: false, seconds: null }
      return { valid: true, seconds: Math.round(seconds) }
    }
    function nextRovingIndex(length, current, key, cols = 1) {
      if (length <= 0) return -1
      const at = Math.min(length - 1, Math.max(0, Number.isInteger(current) ? current : 0))
      if (key === 'Home') return 0
      if (key === 'End') return length - 1
      if (key === 'ArrowRight') return (at + 1) % length
      if (key === 'ArrowLeft') return (at - 1 + length) % length
      if (key === 'ArrowDown') { const next = at + Math.max(1, cols); return next < length ? next : at }
      if (key === 'ArrowUp') { const next = at - Math.max(1, cols); return next >= 0 ? next : at }
      return at
    }
    /** Localized, path-free warnings derived from safe library diagnostics. */
    function libraryDiagnostics(t, data) {
      if (!data) return []
      const messages = []
      for (const note of new Set(data.notes || [])) {
        const key = `library.note.${note}`
        const text = t(key)
        if (text !== key) messages.push(text)
      }
      for (const source of data.sources || []) {
        if (!source?.error) continue
        const kindKey = `library.source.${source.kind}`
        const kind = t(kindKey) === kindKey ? String(source.kind) : t(kindKey)
        messages.push(t('library.source-error', { kind, code: source.error }))
      }
      return [...new Set(messages)]
    }
    function filterLibrary(items, query, sort) {
      const cols = query.trim().toLocaleLowerCase()
      const filtered = cols.length === 0 ? items.slice() : items.filter(item => {
        const haystack = [item.title, item.description, ...(item.tags || [])].join(' ').toLocaleLowerCase()
        return haystack.includes(cols)
      })
      if (sort === 'recent') filtered.sort((a, b) => (b.subscribedAt ?? 0) - (a.subscribedAt ?? 0))
      else filtered.sort((a, b) => String(a.title).localeCompare(String(b.title), 'zh-Hans-CN'))
      return filtered
    }
    function blockedReason() {
      if (document.documentElement.hasAttribute('data-dsh-skin')) return 'skin'
      if (document.body?.hasAttribute('data-we-wallpaper')) return 'other-wallpaper'
      if (typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-transparency: reduce)').matches) return 'reduced-transparency'
      return null
    }
    function transparencyValue(value, fallback) {
      const number = Number(value)
      if (!Number.isFinite(number)) return fallback
      return Math.round(Math.min(1, Math.max(0, number)) * 10000) / 10000
    }
    function transparencyFor(settings) {
      const input = settings && typeof settings === 'object' ? settings.transparency : null
      const result = {}
      for (const key of REGION_KEYS) result[key] = transparencyValue(input ? input[key] : undefined, DEFAULT_TRANSPARENCY[key])
      return result
    }
    function rgbaFromRgb(rgb, alpha) {
      const a = Math.round(Math.min(1, Math.max(0, alpha)) * 10000) / 10000
      return `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${a})`
    }
    /** Compute per-scheme fill colors for the four DSH surface regions. */
    function regionFills(transparency) {
      const values = {}
      for (const key of REGION_KEYS) values[key] = transparencyValue(transparency ? transparency[key] : undefined, DEFAULT_TRANSPARENCY[key])
      const result = {}
      for (const key of REGION_KEYS) {
        const alpha = 1 - values[key]
        result[key] = {
          light: rgbaFromRgb(REGION_COLORS[key].light, alpha),
          dark: rgbaFromRgb(REGION_COLORS[key].dark, alpha),
        }
      }
      return result
    }
    const REGION_MARKER_CSS = [
      '[data-dshw-frame]{background:transparent!important;--dsh-windows-content-radius:0px!important}',
      // The Windows native title bar overlay paints the top strip from the
      // --dsw-specific-sidebar-fill probe. On Windows Electron paints only the
      // ~136 CSS px window-controls region natively, so the HTML strip paints
      // the rest and leaves that region transparent to avoid double alpha.
      '[data-dshw-frame]::before{background:linear-gradient(to right,var(--dshw-fill-topbar) 0,var(--dshw-fill-topbar) calc(100% - 136px),rgba(0,0,0,0) calc(100% - 136px),rgba(0,0,0,0) 100%)!important}',
      '[data-dshw-sidebar-part]{background:transparent!important}',
      '[data-dshw-sidebar-col] [class*="scrollFade"]{background:transparent!important}',
      '[data-dshw-center]{background:var(--dshw-fill-base)!important;border-radius:0!important;--dsw-alias-bg-base:transparent!important}',
      '[data-dshw-center-part]{background:transparent!important}',
      '[data-dshw-dialog-mask]{inset:0!important}',
    ].join('')
    function regionCssText(status, scheme) {
      const settings = status?.settings
      const transparency = transparencyFor(settings)
      const fills = regionFills(transparency)
      const pick = key => fills[key][scheme === 'light' ? 'light' : 'dark']
      const topbarFill = rgbaFromRgb(topbarRgbFor(status, scheme), 1 - transparency.topbar)
      const sidebarTokens = scopedSurfaceTokens(transparency.sidebar, scheme)
      const composerTokens = scopedSurfaceTokens(transparency.composer, scheme)
      let css = `html{--dshw-fill-topbar:${topbarFill};--dshw-fill-sidebar:${pick('sidebar')};--dshw-fill-composer:${pick('composer')};--dshw-fill-base:${pick('base')};}${REGION_MARKER_CSS}`
      css += `[data-dshw-sidebar-col]{background:var(--dshw-fill-sidebar)!important;--dsw-specific-sidebar-fill:var(--dshw-fill-sidebar)!important;--dsw-alias-bg-base:transparent!important;${sidebarTokens}}`
      css += `[data-composer-card]{background:var(--dshw-fill-composer)!important;--dsw-alias-bg-base:transparent!important;${composerTokens}}`
      // Every detected foreground surface always gets the original theme
      // palette inside its own scope. Floating UI never follows main-page
      // transparency: DSH settings/modals, native popups and third-party
      // overlays such as dsh-opencode-go's shell.overlay dialog stay readable.
      const layer2 = SURFACE_TOKENS['--dsw-alias-bg-layer-2'][scheme === 'light' ? 'light' : 'dark']
      const dialogTokens = scopedSurfaceTokens(0, scheme)
      css += `[data-dshw-readable-surface]:not(.dshw-root){${dialogTokens}}`
      // Last-resort fallback only for detected panels that still have no
      // usable background after the token scope (hardcoded transparent UI).
      css += `[data-dshw-readable-solid]:not(.dshw-root){background:${rgbaFromRgb(layer2, 1)}!important}`
      return css
    }
    function titlebarInset() {
      try {
        const raw = getComputedStyle(document.documentElement).getPropertyValue('--dsh-windows-titlebar-height')
        const value = Number.parseFloat(raw)
        if (Number.isFinite(value) && value >= 0 && value <= 120) return value
      } catch { /* ignore */ }
      try {
        return document.documentElement?.hasAttribute?.('data-windows-titlebar') ? 40 : 0
      } catch { return 0 }
    }
    function viewportSize() {
      const width = Number(window.innerWidth)
      const height = Number(window.innerHeight)
      return { width: Number.isFinite(width) && width > 0 ? width : 1280, height: Number.isFinite(height) && height > 0 ? height : 800 }
    }
    function defaultWindowGeometry(width, height, topInset = 0) {
      const margin = WINDOW_MARGIN
      const availW = Math.max(320, width - margin * 2)
      const availH = Math.max(320, height - topInset - margin * 2)
      const w = Math.min(WINDOW_DEFAULT.width, availW)
      const h = Math.min(WINDOW_DEFAULT.height, availH)
      return {
        x: Math.round(margin + (availW - w) / 2),
        y: Math.round(topInset + margin + (availH - h) / 2),
        w: Math.round(w),
        h: Math.round(h),
      }
    }
    function clampWindowGeometry(geometry, width, height, topInset = 0) {
      const margin = WINDOW_MARGIN
      const availW = Math.max(320, width - margin * 2)
      const availH = Math.max(320, height - topInset - margin * 2)
      const minW = Math.min(WINDOW_MIN.width, availW)
      const minH = Math.min(WINDOW_MIN.height, availH)
      const rawW = Number(geometry?.w)
      const rawH = Number(geometry?.h)
      const w = Math.round(Math.min(availW, Math.max(minW, Number.isFinite(rawW) && rawW > 0 ? rawW : WINDOW_DEFAULT.width)))
      const h = Math.round(Math.min(availH, Math.max(minH, Number.isFinite(rawH) && rawH > 0 ? rawH : WINDOW_DEFAULT.height)))
      const rawX = Number(geometry?.x)
      const rawY = Number(geometry?.y)
      // The floating library may be dragged beyond the DSH viewport edges,
      // but at least a 96 px header grip and 44 px of header height stay
      // reachable inside it, so it can always be dragged back or reset.
      const minX = -(w - WINDOW_KEEP_X)
      const maxX = Math.max(minX, width - WINDOW_KEEP_X)
      const minY = topInset - 16
      const maxY = Math.max(minY, height - WINDOW_KEEP_Y)
      const fallbackX = margin + (availW - w) / 2
      const fallbackY = topInset + margin + (availH - h) / 2
      const x = Math.round(Math.min(maxX, Math.max(minX, Number.isFinite(rawX) ? rawX : fallbackX)))
      const y = Math.round(Math.min(maxY, Math.max(minY, Number.isFinite(rawY) ? rawY : fallbackY)))
      return { x, y, w, h }
    }
    function gridColumnsForWidth(width) {
      if (width >= 950) return 6
      if (width >= 780) return 5
      if (width >= 620) return 4
      if (width >= 480) return 3
      if (width >= 380) return 2
      return 1
    }

    // colour/luminance helpers
    const channelToLinear = c => { const s = c / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4 }
    function relativeLuminance(r, g, b) { return 0.2126 * channelToLinear(r) + 0.7152 * channelToLinear(g) + 0.0722 * channelToLinear(b) }
    function hexToRgb(hex) { const m = /^#([0-9a-f]{6})$/i.exec(String(hex || '')); return m ? [0, 2, 4].map(o => parseInt(m[1].slice(o, o + 2), 16)) : null }
    function rgbToHex(r, g, b) { return `#${[r, g, b].map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('')}` }
    function rgbToHsl(r, g, b) {
      const red = r / 255, green = g / 255, blue = b / 255
      const max = Math.max(red, green, blue), min = Math.min(red, green, blue), l = (max + min) / 2
      if (max === min) return { h: 0, s: 0, l }
      const d = max - min, s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
      let hh = max === red ? (green - blue) / d + (green < blue ? 6 : 0) : max === green ? (blue - red) / d + 2 : (red - green) / d + 4
      return { h: hh / 6, s, l }
    }
    function hslToRgb(hh, s, l) {
      if (s === 0) return [l * 255, l * 255, l * 255]
      const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q
      const f = tt => { let v = tt; if (v < 0) v += 1; if (v > 1) v -= 1; return v < 1 / 6 ? p + (q - p) * 6 * v : v < 1 / 2 ? q : v < 2 / 3 ? p + (q - p) * (2 / 3 - v) * 6 : p }
      return [f(hh + 1 / 3) * 255, f(hh) * 255, f(hh - 1 / 3) * 255]
    }
    function rgbLuminance(rgb) { return relativeLuminance(rgb[0], rgb[1], rgb[2]) }
    function contrastRatio(a, b) {
      const la = rgbLuminance(a), lb = rgbLuminance(b)
      return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05)
    }
    function mixRgb(base, accent, strength) {
      const t = Math.min(1, Math.max(0, strength))
      return [0, 1, 2].map(i => Math.round(base[i] * (1 - t) + accent[i] * t))
    }
    /**
     * Fit a wallpaper accent to a palette-safe color. Fill/text contrast on
     * the primary button and link contrast on the theme base both need 4.5:1;
     * lightness and saturation are bounded for a stable, non-neon accent.
     * Returns null when the source is gray or no safe color exists.
     */
    function fitAccentColor(hex, scheme) {
      const rgb = hexToRgb(hex); if (rgb === null) return null
      const hsl = rgbToHsl(rgb[0], rgb[1], rgb[2]); if (hsl.s < 0.15) return null
      const s = Math.min(0.76, Math.max(0.42, hsl.s))
      const text = ACCENT_TEXT[scheme === 'light' ? 'light' : 'dark']
      // Text accents also appear on tinted bubbles, not just the white/base
      // canvas. Fit against the worst common surface for each theme.
      const backgrounds = scheme === 'light'
        ? [ACCENT_BASE.light, [255, 255, 255], [237, 243, 254]]
        : [ACCENT_BASE.dark, [44, 44, 46], [53, 54, 56]]
      const lo = scheme === 'light' ? 0.18 : 0.42
      const hi = scheme === 'light' ? 0.68 : 0.94
      const desired = scheme === 'light' ? 0.36 : 0.70
      let best = null
      let bestScore = Infinity
      let bestL = desired
      for (let i = 0; i <= 76; i++) {
        const l = lo + (hi - lo) * (i / 76)
        const color = hslToRgb(hsl.h, s, l)
        if (contrastRatio(color, text) < 4.5 || backgrounds.some(bg => contrastRatio(color, bg) < 4.5)) continue
        const score = Math.abs(l - desired)
        if (score < bestScore) { best = color; bestScore = score; bestL = l }
      }
      if (best === null) return null
      return { hex: rgbToHex(best[0], best[1], best[2]), rgb: best, h: hsl.h, s, l: bestL }
    }
    /**
     * Fit a saturated fill for controls that always draw a white icon/label on
     * top (for example the send button uses --dsw-alias-button-info-fill with
     * --dsw-alias-label-on-color). This is independent from the brighter text
     * and brand accent fitted above.
     */
    function fitFillColor(hex, scheme, offset = 0) {
      const rgb = hexToRgb(hex); if (rgb === null) return null
      const hsl = rgbToHsl(rgb[0], rgb[1], rgb[2]); if (hsl.s < 0.15) return null
      const s = Math.min(0.80, Math.max(0.46, hsl.s))
      const white = [255, 255, 255]
      const desired = (scheme === 'light' ? 0.40 : 0.42) + offset
      let best = null
      let bestScore = Infinity
      let bestL = desired
      for (let i = 0; i <= 100; i++) {
        const l = 0.16 + (0.58 - 0.16) * (i / 100)
        const color = hslToRgb(hsl.h, s, l)
        if (contrastRatio(color, white) < 4.6) continue
        const score = Math.abs(l - desired)
        if (score < bestScore) { best = color; bestScore = score; bestL = l }
      }
      if (best === null) return null
      return { hex: rgbToHex(best[0], best[1], best[2]), rgb: best, h: hsl.h, s, l: bestL }
    }
    /** Shift a fitted accent for hover while preserving its contrast margin. */
    function hoverAccent(fit, scheme) {
      const dir = scheme === 'dark' ? 1 : -1
      const backgrounds = scheme === 'light'
        ? [ACCENT_BASE.light, [255, 255, 255], [237, 243, 254]]
        : [ACCENT_BASE.dark, [44, 44, 46], [53, 54, 56]]
      const text = ACCENT_TEXT[scheme === 'light' ? 'light' : 'dark']
      for (let step = 1; step <= 8; step++) {
        const l = Math.min(0.97, Math.max(0.10, fit.l + dir * step * 0.015))
        const color = hslToRgb(fit.h, fit.s, l)
        if (contrastRatio(color, text) >= 4.5 && backgrounds.every(bg => contrastRatio(color, bg) >= 4.5)) return rgbToHex(color[0], color[1], color[2])
      }
      return fit.hex
    }
    function adjustAccent(hex, scheme) {
      const fit = fitAccentColor(hex, scheme === 'light' ? 'light' : 'dark')
      return fit ? fit.hex : null
    }
    /** Build one coordinated, contrast-checked accent token family per scheme. */
    function accentTokensFor(hex) {
      if (!hex) return null
      const light = fitAccentColor(hex, 'light')
      const dark = fitAccentColor(hex, 'dark')
      if (light === null && dark === null) return null
      const lightFill = fitFillColor(hex, 'light', 0)
      const darkFill = fitFillColor(hex, 'dark', 0)
      const lightFillHover = fitFillColor(hex, 'light', 0.07)
      const darkFillHover = fitFillColor(hex, 'dark', -0.06)
      const make = (fit, scheme) => {
        if (fit === null) return {}
        const hover = hoverAccent(fit, scheme)
        return {
          '--dsw-alias-brand-primary': fit.hex,
          '--dsw-alias-brand-primary-new-colorprimary-new-color': fit.hex,
          '--dsw-alias-brand-text': fit.hex,
          '--dsw-alias-link': fit.hex,
          '--dsw-alias-state-business-primary': fit.hex,
          '--dsw-alias-button-primary-hover': hover,
        }
      }
      const lightTokens = make(light, 'light')
      const darkTokens = make(dark, 'dark')
      const result = {}
      for (const name of new Set([...Object.keys(lightTokens), ...Object.keys(darkTokens)])) {
        if (name in lightTokens && name in darkTokens) result[name] = { light: lightTokens[name], dark: darkTokens[name] }
      }
      if (lightFill && darkFill) {
        result['--dsw-alias-button-info-fill'] = { light: lightFill.hex, dark: darkFill.hex }
        result['--dsw-alias-button-info-hover'] = {
          light: (lightFillHover ?? lightFill).hex,
          dark: (darkFillHover ?? darkFill).hex,
        }
      }
      return result
    }
    /** Convert a non-overlay surface token's original fill to a translucent fill at transparency t. */
    function surfaceColor(name, scheme, transparency) {
      const spec = SURFACE_TOKENS[name]
      if (!spec) return null
      const color = spec[scheme === 'light' ? 'light' : 'dark']
      const originalAlpha = color[3] ?? 1
      const factor = 1 - transparencyValue(transparency, 0)
      return rgbaFromRgb(color, originalAlpha * factor)
    }
    function scopedSurfaceTokens(transparency, scheme) {
      let result = ''
      for (const name of Object.keys(SURFACE_TOKENS)) {
        if (OVERLAY_TOKENS.has(name)) continue
        result += `${name}:${surfaceColor(name, scheme, transparency)};`
      }
      return result
    }
    function topbarRgbFor(status, scheme) {
      return REGION_COLORS.topbar[scheme === 'light' ? 'light' : 'dark']
    }
    function extractAccentFromPixels(data) {
      const count = Math.floor((data?.length ?? 0) / 4)
      if (count === 0) return null
      const bins = Array.from({ length: 12 }, () => ({ w: 0, r: 0, g: 0, b: 0 }))
      const stride = Math.max(1, Math.floor(count / 6000))
      for (let p = 0; p < count; p += stride) {
        const o = p * 4
        const alpha = data[o + 3] ?? 255
        if (alpha < 128) continue
        const r = data[o], g = data[o + 1], b = data[o + 2]
        const hsl = rgbToHsl(r, g, b)
        if (hsl.s < 0.18 || hsl.l < 0.10 || hsl.l > 0.94) continue
        const weight = hsl.s * (0.55 + (1 - Math.abs(hsl.l - 0.5) * 1.4))
        const bin = bins[Math.floor((hsl.h % 1) * 12) % 12]
        bin.w += weight
        bin.r += r * weight
        bin.g += g * weight
        bin.b += b * weight
      }
      let best = null
      for (const bin of bins) if (bin.w > 0 && (best === null || bin.w > best.w)) best = bin
      if (best === null) return null
      return rgbToHex(best.r / best.w, best.g / best.w, best.b / best.w)
    }
    function hexToWeColor(hex) {
      const rgb = hexToRgb(hex); if (rgb === null) return null
      return rgb.map(v => (v / 255).toFixed(4)).join(' ')
    }
    function brightnessFromPixels(data) {
      const count = Math.floor(data.length / 4); if (count === 0) return 0.5
      const luminances = new Float32Array(count)
      for (let p = 0, o = 0; p < count; p++, o += 4) { luminances[p] = relativeLuminance(data[o], data[o + 1], data[o + 2]) }
      luminances.sort(); return luminances[Math.floor((count - 1) * 0.85)] ?? 0.5
    }
    function sampleElement(element) {
      try {
        const canvas = document.createElement('canvas'); canvas.width = 64; canvas.height = 36
        const ctx = canvas.getContext('2d', { willReadFrequently: true })
        ctx.drawImage(element, 0, 0, 64, 36)
        const data = ctx.getImageData(0, 0, 64, 36).data
        return { lum: brightnessFromPixels(data), accent: extractAccentFromPixels(data) }
      } catch { return null }
    }
    function sampleDataUrl(url) {
      return new Promise(resolve => {
        const image = new Image()
        image.onload = () => resolve(sampleElement(image))
        image.onerror = () => resolve(null)
        image.src = url
      })
    }
    function sampleImageUrl(url) {
      return new Promise(resolve => {
        const image = new Image(); image.decoding = 'async'
        image.onload = () => resolve(sampleElement(image)); image.onerror = () => resolve(null); image.src = url
      })
    }
    /**
     * Veil opacity required for readable text *after* translucent DSH surfaces
     * are composited. Dark target: final background luminance <= 0.09 (primary
     * text >= 7:1, secondary >= 4.5:1); light target: >= 0.80. No more hidden
     * 90%-of-original rule and no more double-darkening.
     */
    function solveVeilAlpha(scheme, luminance, dim = 0) {
      const T = 0.35
      let required = 0
      if (scheme === 'dark') {
        const ls = relativeLuminance(21, 21, 23)
        const inner = (0.09 - (1 - T) * ls) / T
        if (luminance > inner) required = (luminance - inner) / Math.max(1e-4, luminance - ls)
      } else {
        const inner = (0.80 - (1 - T)) / T
        if (luminance < inner) required = (inner - luminance) / Math.max(1e-4, 1 - luminance)
      }
      return Math.round(Math.max(0, Math.min(0.92, Math.max(dim || 0, required))) * 1000) / 1000
    }
    function transformFor(options) {
      if (options.fit === 'zoom') return `scale(${options.zoom})`
      if (options.fit === 'position') return `translate(${(50 - options.positionX).toFixed(2)}%, ${(50 - options.positionY).toFixed(2)}%) scale(${options.zoom})`
      return 'none'
    }
    /**
     * Overlay still-pending slider edits on any status response. The caller
     * releases a draft only after its own save settles, so an older poll or an
     * intermediate POST response can never make the controlled inputs jump.
     */
    function mergePendingSettings(settings, pendingTransparency, pendingOptions, globalDraft) {
      if (!settings) return settings
      let next = settings
      if (globalDraft) next = { ...next, ...globalDraft }
      if (pendingTransparency) {
        next = { ...next, transparency: { ...transparencyFor(next), ...pendingTransparency } }
      }
      if (pendingOptions && pendingOptions.size > 0) {
        const wallpapers = { ...(next.wallpapers || {}) }
        for (const [id, draft] of pendingOptions) {
          wallpapers[id] = { ...(wallpapers[id] || {}), ...draft.patch }
        }
        next = { ...next, wallpapers }
      }
      return next
    }

    // ------------------------------------------------------------------
    // Background controller and live renderer
    // ------------------------------------------------------------------
    const engine = {
      layer: null, veil: null, stage: null, player: null, video: null, preview: null, builtKey: null,
      seq: 0, lum: 0.35, accent: null, appliedColor: null, tokenDisposer: null, tokenSig: null, bgStyle: null,
      active: false, status: null, loading: false, error: null, fallback: false, kind: null, disposed: false, dpr: null,
      regionStyle: null, regionSig: null, regionObserver: null, regionMarkTimer: null, readableFallbackTimer: null,
      abort: null,
      webBusy: false, webTask: 0, webTargetKey: null, pendingRebuild: null,
    }
    let webwallPromise = null
    function loadWebWallGL() {
      if (window.WebWallGL) return Promise.resolve(window.WebWallGL)
      if (webwallPromise) return webwallPromise
      webwallPromise = new Promise((resolve, reject) => {
        const script = document.createElement('script')
        script.src = ROUTES.vendor
        script.async = true
        script.onload = () => window.WebWallGL ? resolve(window.WebWallGL) : reject(new Error('WebWallGL global is unavailable'))
        script.onerror = () => reject(new Error('WebWallGL script failed to load'))
        document.head.append(script)
      })
      webwallPromise.catch(() => { webwallPromise = null })
      return webwallPromise
    }
    function themeScheme() {
      try {
        const active = runtime.theme?.getTheme?.()?.active?.colorScheme
        if (active === 'light' || active === 'dark') return active
      } catch { /* fall through to the DOM */ }
      const inline = document.documentElement.style.colorScheme || ''
      const computed = typeof getComputedStyle === 'function' ? getComputedStyle(document.documentElement).colorScheme || '' : ''
      const value = `${inline} ${computed}`.toLowerCase()
      if (value.includes('dark')) return 'dark'
      if (value.includes('light')) return 'light'
      return typeof window.matchMedia === 'function' && !window.matchMedia('(prefers-color-scheme: dark)').matches ? 'light' : 'dark'
    }
    function optionsFor(status, id) {
      const override = status?.settings?.wallpapers?.[id]
      return override ? { ...DEFAULT_OPTIONS, ...override } : DEFAULT_OPTIONS
    }
    function trustFor(status, id) {
      return status?.trust?.entries?.[id] ?? { scripts: 'none', network: 'none' }
    }
    function trustActive(status, id, capability) {
      return trustFor(status, id)[capability] === 'active'
    }
    function buildModeKey(status, current) {
      if (current?.type === 'web') {
        if (!trustActive(status, current.id, 'scripts')) return 'web-preview'
        return trustActive(status, current.id, 'network') ? 'web-scripts-net' : 'web-scripts-local'
      }
      return trustActive(status, current.id, 'scripts') ? 'scripts' : 'static'
    }
    /** Resolve veil inputs for one wallpaper: explicit per-id override or global defaults. */
    function veilSettingsFor(status, id) {
      const options = optionsFor(status, id)
      if (options.veilMode === 'custom') {
        return {
          autoVeil: options.autoVeil === true,
          dim: Math.max(0, Math.min(0.9, Number(options.dim) || 0)),
        }
      }
      const settings = status?.settings ?? {}
      return {
        autoVeil: settings.autoVeil === true,
        dim: Math.max(0, Math.min(0.9, Number(settings.dim) || 0)),
      }
    }
    function accentKeyFor(status) {
      const current = status?.current
      if (!current) return null
      return `${current.id}|${current.media?.rev || current.previewRev || ''}|${buildModeKey(status, current)}`
    }
    /** Manual color > sampled wallpaper pixels > declared Wallpaper Engine color. */
    function accentSourceFor(status) {
      const current = status?.current
      if (!current) return null
      const manual = optionsFor(status, current.id).color
      if (manual) return manual
      if (engine.accent && engine.accent.key === accentKeyFor(status)) return engine.accent.color
      return current.schemeColor || null
    }
    function setBgState(patch) { bgStore.set(previous => ({ ...previous, ...patch })) }
    function tokenOverridesFor(status) {
      const settings = status?.settings ?? {}
      const transparency = transparencyFor(settings)
      const tokens = {}
      for (const name of Object.keys(SURFACE_TOKENS)) {
        // Floating UI tokens are never faded by wallpaper transparency; leave
        // the original DSH theme values in place.
        if (OVERLAY_TOKENS.has(name)) continue
        tokens[name] = {
          light: surfaceColor(name, 'light', transparency.base),
          dark: surfaceColor(name, 'dark', transparency.base),
        }
      }
      // The preload reads --dsw-specific-sidebar-fill from a body-level probe
      // to colour the native Windows title bar. Use the top-bar fill on body;
      // the real sidebar overrides this token inside its own column.
      tokens['--dsw-specific-sidebar-fill'] = {
        light: rgbaFromRgb(topbarRgbFor(status, 'light'), 1 - transparency.topbar),
        dark: rgbaFromRgb(topbarRgbFor(status, 'dark'), 1 - transparency.topbar),
      }
      if (settings.accentFromWallpaper && status?.current) {
        const palette = accentTokensFor(accentSourceFor(status))
        if (palette) Object.assign(tokens, palette)
      }
      return tokens
    }
    function applyTokens(status) {
      const theme = runtime.theme
      if (!theme || typeof theme.overrideTokens !== 'function') return
      const tokens = tokenOverridesFor(status)
      const signature = JSON.stringify(tokens)
      if (signature === engine.tokenSig) return
      const previous = engine.tokenDisposer
      engine.tokenSig = signature
      engine.tokenDisposer = null
      if (previous) { try { previous() } catch { /* layer already removed */ } }
      try {
        engine.tokenDisposer = theme.overrideTokens(NS, tokens)
      } catch (error) {
        engine.tokenSig = null
        engine.tokenDisposer = null
        engine.error = 'Theme tokens: ' + errorMessage(error)
        setBgState({ error: engine.error })
      }
    }
    function dropTokens() {
      const dispose = engine.tokenDisposer
      engine.tokenDisposer = null
      engine.tokenSig = null
      if (dispose) { try { dispose() } catch { /* layer already removed */ } }
    }
    function canQueryDom() {
      return typeof document.querySelector === 'function' && typeof document.querySelectorAll === 'function'
    }
    const READABLE_ATTRS = ['data-dshw-readable-surface', 'data-dshw-readable-solid-candidate', 'data-dshw-readable-solid', 'data-dshw-dialog-mask']
    const LAYOUT_MARKER_ATTRS = ['data-dshw-frame', 'data-dshw-sidebar-col', 'data-dshw-sidebar-part', 'data-dshw-center', 'data-dshw-center-part']
    function clearReadableSurfaces() {
      if (!canQueryDom()) return
      for (const attr of READABLE_ATTRS) {
        for (const node of document.querySelectorAll(`[${attr}]`)) {
          try { node.removeAttribute(attr) } catch { /* ignore */ }
        }
      }
    }
    function clearRegionMarkers() {
      if (!canQueryDom()) return
      for (const attr of LAYOUT_MARKER_ATTRS) {
        for (const node of document.querySelectorAll(`[${attr}]`)) {
          try { node.removeAttribute(attr) } catch { /* ignore */ }
        }
      }
    }
    /**
     * Return the mask sibling when `dialog` is an actual modal panel inside a
     * presentation overlay. Image-lightbox roots and non-modal popovers return
     * null even though they carry role="dialog".
     */
    function modalMaskFor(dialog, parent) {
      if (!dialog || !parent || parent === document.body) return null
      try {
        if (typeof dialog.getAttribute !== 'function' || dialog.getAttribute('role') !== 'dialog') return null
        if (dialog.getAttribute('aria-modal') !== 'true') return null
        const parentRole = typeof parent.getAttribute === 'function' ? parent.getAttribute('role') : null
        if (parentRole && parentRole !== 'presentation') return null
        for (const child of parent.children || []) {
          if (child === dialog) continue
          let hidden = false
          try { hidden = child.getAttribute('aria-hidden') === 'true' } catch { hidden = false }
          let className = ''
          try { className = typeof child.className === 'string' ? child.className : '' } catch { className = '' }
          if (hidden && /mask|backdrop/i.test(className)) return child
        }
      } catch { /* malformed DOM nodes are ignored */ }
      return null
    }
    /** Mark backdrop masks of DSH native modal/settings panels for full-viewport coverage. */
    function markDialogMasks() {
      if (!canQueryDom()) return
      let dialogs
      try { dialogs = document.querySelectorAll('[role="dialog"][aria-modal="true"]:not(.dshw-root)') } catch { return }
      const keep = new Set()
      for (const dialog of dialogs) {
        const parent = dialog.parentElement
        const mask = modalMaskFor(dialog, parent)
        if (!mask) continue
        mask.setAttribute('data-dshw-dialog-mask', '')
        keep.add(mask)
      }
      for (const node of document.querySelectorAll('[data-dshw-dialog-mask]')) {
        if (!keep.has(node)) { try { node.removeAttribute('data-dshw-dialog-mask') } catch { /* ignore */ } }
      }
    }

    function readableExcluded(node) {
      try { return Boolean(node.closest('.dshw-root,.dshw-layer,#dshw-bg-layer,[data-dshw-ignore]')) } catch { return false }
    }
    function readableRect(node) {
      try {
        const rect = node.getBoundingClientRect()
        return { width: Number(rect.width) || 0, height: Number(rect.height) || 0 }
      } catch { return { width: 0, height: 0 } }
    }
    function colorAlpha(value) {
      if (!value || value === 'transparent') return 0
      const match = /rgba?\(([^)]+)\)/i.exec(value)
      if (!match) return 1
      const parts = match[1].split(/[,\s/]+/).filter(Boolean)
      if (parts.length < 4) return 1
      const alpha = Number.parseFloat(parts[3])
      return Number.isFinite(alpha) ? alpha : 1
    }
    function readableStyle(node) {
      try { return typeof getComputedStyle === 'function' ? getComputedStyle(node) : null } catch { return null }
    }
    function markReadable(node, eligible) {
      try {
        node.setAttribute('data-dshw-readable-surface', '')
        if (eligible) node.setAttribute('data-dshw-readable-solid-candidate', '')
        else node.removeAttribute('data-dshw-readable-solid-candidate')
        return true
      } catch { return false }
    }
    /**
     * Find the foreground surface inside a fixed overlay that has no dialog
     * semantics (for example dsh-context's .lc-modal-backdrop > .lc-modal-card).
     * Chooses the largest visible non-fullscreen box with a painted surface.
     */
    function findReadablePanel(root) {
      let best = null
      let bestArea = -1
      let nodes = []
      try { nodes = root.querySelectorAll('*') } catch { return null }
      const viewport = viewportSize()
      for (const node of nodes) {
        if (readableExcluded(node)) continue
        const rect = readableRect(node)
        if (rect.width < 80 || rect.height < 40) continue
        if (rect.width >= viewport.width * 0.95 && rect.height >= viewport.height * 0.95) continue
        const style = readableStyle(node)
        if (!style) continue
        const alpha = colorAlpha(style.backgroundColor)
        const shadow = Boolean(style.boxShadow && style.boxShadow !== 'none')
        const image = Boolean(style.backgroundImage && style.backgroundImage !== 'none')
        const border = Boolean(style.borderRadius && style.borderRadius !== '0px' && (alpha > 0 || shadow))
        if (!(alpha > 0.02 || shadow || image || border)) continue
        const area = rect.width * rect.height
        if (area > bestArea) { best = node; bestArea = area }
      }
      return best
    }
    /**
     * Unified foreground readability scope: true dialog/menu/popover surfaces
     * plus role-less modals rendered by third-party plugins. Image-lightbox
     * full-screen roots and our own UI are deliberately excluded.
     */
    function markReadableSurfaces() {
      if (!canQueryDom()) return
      const keep = new Set()
      const keepEligible = new Set()
      const viewport = viewportSize()
      const accept = (node, eligible) => {
        if (!markReadable(node, eligible)) return
        keep.add(node); if (eligible) keepEligible.add(node)
      }
      // 1. Semantic foreground nodes. Full-viewport dialog roots are backdrops
      // (DSH image lightbox), never panels.
      let semantic = []
      try { semantic = document.querySelectorAll('[role="dialog"],[role="alertdialog"],[role="menu"],[role="listbox"],[role="tooltip"],[data-dshw-readable-opt-in]') } catch { semantic = [] }
      for (const node of semantic) {
        if (readableExcluded(node)) continue
        const rect = readableRect(node)
        if (rect.width < 24 || rect.height < 16) continue
        if (rect.width >= viewport.width * 0.92 && rect.height >= viewport.height * 0.92) continue
        const role = typeof node.getAttribute === 'function' ? node.getAttribute('role') : ''
        accept(node, role === 'dialog' || role === 'alertdialog' || node.hasAttribute?.('data-dshw-readable-opt-in'))
      }
      // 2. Overlays rendered in DSH's shell.overlay slot (third-party dialogs).
      let overlay = null
      try { overlay = document.querySelector('[data-shell-overlay]') } catch { overlay = null }
      if (overlay && overlay.children) {
        for (const child of overlay.children) {
          if (readableExcluded(child)) continue
          if (child.matches?.('[data-dshw-readable-surface]') || child.querySelector?.('[data-dshw-readable-surface]')) continue
          const rect = readableRect(child)
          if (rect.width < 24 || rect.height < 16) continue
          const panel = findReadablePanel(child)
          if (panel) accept(panel, true)
        }
      }
      // 3. Portals mounted directly under body without dialog semantics.
      if (document.body?.children) {
        for (const child of document.body.children) {
          if (readableExcluded(child)) continue
          if (child.matches?.('[role="dialog"][aria-modal="true"]')) continue
          if (child.querySelector?.('[data-dshw-readable-surface]')) continue
          const style = readableStyle(child)
          if (!style || (style.position !== 'fixed' && style.position !== 'absolute')) continue
          const rect = readableRect(child)
          if (rect.width < viewport.width * 0.6 || rect.height < viewport.height * 0.6) continue
          const panel = findReadablePanel(child)
          if (panel) accept(panel, true)
        }
      }
      for (const attr of ['data-dshw-readable-surface', 'data-dshw-readable-solid-candidate', 'data-dshw-dialog-mask']) {
        for (const node of document.querySelectorAll(`[${attr}]`)) {
          if (attr === 'data-dshw-dialog-mask') continue
          if (attr === 'data-dshw-readable-surface' && keep.has(node)) continue
          if (attr === 'data-dshw-readable-solid-candidate' && keepEligible.has(node)) continue
          try { node.removeAttribute(attr) } catch { /* ignore */ }
        }
      }
    }
    const keepSolid = new Set()
    /** Give detected hardcoded-transparent panels a solid theme surface as a last resort. */
    function applyReadableFallback() {
      keepSolid.clear()
      if (!canQueryDom()) return
      for (const node of document.querySelectorAll('[data-dshw-readable-solid-candidate]')) {
        if (readableExcluded(node)) continue
        const rect = readableRect(node)
        if (rect.width < 24 || rect.height < 16) continue
        const style = readableStyle(node)
        if (!style) continue
        const hasImage = Boolean(style.backgroundImage && style.backgroundImage !== 'none')
        const alpha = colorAlpha(style.backgroundColor)
        if (!hasImage && alpha < 0.72) {
          try { node.setAttribute('data-dshw-readable-solid', ''); keepSolid.add(node) } catch { /* ignore */ }
        } else {
          try { node.removeAttribute('data-dshw-readable-solid') } catch { /* ignore */ }
        }
      }
      for (const node of document.querySelectorAll('[data-dshw-readable-solid]')) {
        if (!keepSolid.has(node)) { try { node.removeAttribute('data-dshw-readable-solid') } catch { /* ignore */ } }
      }
    }
    function directChildOfFrame(anchor, frame) {
      let node = anchor
      while (node && node.parentElement && node.parentElement !== frame) node = node.parentElement
      return node && node.parentElement === frame ? node : null
    }
    function ancestorsBelow(start, stop, frame) {
      const result = new Set()
      let node = start
      while (node && node !== stop && node !== frame) {
        result.add(node)
        node = node.parentElement
      }
      return result
    }
    function keepLayoutMarkers(attr, keep) {
      for (const node of document.querySelectorAll(`[${attr}]`)) {
        if (!keep.has(node)) { try { node.removeAttribute(attr) } catch { /* ignore */ } }
      }
      for (const node of keep) { try { node.setAttribute(attr, '') } catch { /* ignore */ } }
    }
    /** Incrementally tag DSH's stable layout nodes without touching floating-UI markers. */
    function markLayoutRegions(frame) {
      const sidebarAnchor = frame.querySelector('[data-sidebar-scrollport]') || frame.querySelector('[data-sidebar-toggle]')
      const sidebarCol = sidebarAnchor ? directChildOfFrame(sidebarAnchor, frame) : null
      const composerAnchor = frame.querySelector('[data-composer-card]') || frame.querySelector('[data-composer-dock]')
      const center = composerAnchor ? directChildOfFrame(composerAnchor, frame) : null
      const sidebarParts = sidebarAnchor && sidebarCol ? ancestorsBelow(sidebarAnchor, sidebarCol, frame) : new Set()
      const isComposerCard = Boolean(composerAnchor && composerAnchor.hasAttribute?.('data-composer-card'))
      const centerStart = composerAnchor ? (isComposerCard ? composerAnchor.parentElement : composerAnchor) : null
      const centerParts = center && centerStart ? ancestorsBelow(centerStart, center, frame) : new Set()
      keepLayoutMarkers('data-dshw-frame', new Set([frame]))
      keepLayoutMarkers('data-dshw-sidebar-col', sidebarCol ? new Set([sidebarCol]) : new Set())
      keepLayoutMarkers('data-dshw-sidebar-part', sidebarParts)
      keepLayoutMarkers('data-dshw-center', center ? new Set([center]) : new Set())
      keepLayoutMarkers('data-dshw-center-part', centerParts)
    }
    /**
     * Refresh layout markers first, then floating-UI markers. Layout refreshes
     * never clear readable-surface or dialog-mask attributes, and the
     * readability pass always runs last so a slow layout path cannot wipe it.
     */
    function markRegions() {
      if (!canQueryDom()) return false
      const overlay = document.querySelector('[data-shell-overlay]')
      const frame = overlay && overlay.parentElement ? overlay.parentElement : null
      if (frame) markLayoutRegions(frame)
      else clearRegionMarkers()
      markDialogMasks()
      markReadableSurfaces()
      return Boolean(frame)
    }
    function applyRegionStyle(status) {
      if (!engine.regionStyle) return
      const css = regionCssText(status, themeScheme())
      if (css === engine.regionSig) return
      engine.regionSig = css
      engine.regionStyle.textContent = css
    }
    function clearRegionStyle() {
      engine.regionSig = null
      if (engine.regionStyle) engine.regionStyle.textContent = ''
      clearRegionMarkers()
      clearReadableSurfaces()
    }
    function scheduleRegionMark() {
      if (engine.regionMarkTimer) return
      engine.regionMarkTimer = setTimeout(() => {
        engine.regionMarkTimer = null
        if (!engine.active) return
        markRegions()
        applyRegionStyle(statusStore.get())
        scheduleReadableFallback()
      }, 120)
    }
    function scheduleReadableFallback() {
      if (engine.readableFallbackTimer) return
      engine.readableFallbackTimer = setTimeout(() => {
        engine.readableFallbackTimer = null
        if (engine.active) applyReadableFallback()
      }, 0)
    }
    function activateBase(scheme) {
      if (engine.bgStyle) engine.bgStyle.textContent = `html{background-color:${scheme === 'dark' ? DARK_STRIP : LIGHT_STRIP};}body{background-color:transparent!important;}`
      if (document.body) document.body.dataset.dshWallpaper = '1'
    }
    function deactivateBase() {
      if (engine.bgStyle) engine.bgStyle.textContent = ''
      if (document.body) delete document.body.dataset.dshWallpaper
    }
    function ensureLayer() {
      if (engine.layer) return
      const layer = document.createElement('div')
      layer.id = 'dshw-bg-layer'
      layer.setAttribute('aria-hidden', 'true')
      const veil = document.createElement('div')
      veil.className = 'dshw-bg-veil'
      layer.append(veil)
      document.body.append(layer)
      engine.layer = layer
      engine.veil = veil
    }
    function teardownStage() {
      if (engine.abort) { try { engine.abort.abort() } catch { /* ignore */ } engine.abort = null }
      if (engine.player) {
        try { engine.player.destroy({ releasePkgCache: true }) } catch { /* already gone */ }
        engine.player = null
      }
      if (engine.video) {
        try { engine.video.pause() } catch { /* ignore */ }
        try { engine.video.removeAttribute('src'); engine.video.load() } catch { /* ignore */ }
        engine.video = null
      }
      engine.preview = null
      if (engine.stage) { engine.stage.remove(); engine.stage = null }
      engine.appliedColor = null
      engine.accent = null
      engine.kind = null
      engine.loading = false
    }
    function veilAlpha(status, scheme, lum) {
      const resolved = veilSettingsFor(status, status?.current?.id)
      const manual = resolved.dim
      if (resolved.autoVeil) return solveVeilAlpha(scheme, lum, manual)
      return manual
    }
    function normalizeDpr() {
      const value = Number(window.devicePixelRatio)
      return Number.isFinite(value) && value > 0 ? value : 1
    }
    function applyAppearance(status) {
      if (!engine.layer || !engine.veil || !status?.settings) return
      applyRegionStyle(status)
      const scheme = themeScheme()
      const options = status.current ? optionsFor(status, status.current.id) : DEFAULT_OPTIONS
      const alpha = veilAlpha(status, scheme, engine.lum)
      if (alpha > 0.0005) {
        engine.veil.style.display = 'block'
        engine.veil.style.background = scheme === 'dark' ? `rgba(21,21,23,${alpha})` : `rgba(255,255,255,${alpha})`
      } else {
        engine.veil.style.display = 'none'
        engine.veil.style.background = 'transparent'
      }
      if (!engine.stage) return
      engine.stage.style.transform = transformFor(options)
      engine.stage.style.filter = options.blur > 0 ? `blur(${options.blur}px)` : 'none'
      const fit = options.fit === 'contain' ? 'contain' : options.fit === 'stretch' ? 'stretch' : 'cover'
      if (engine.player) { try { engine.player.setFit(fit) } catch { /* player not ready */ } }
      const objectFit = fit === 'stretch' ? 'fill' : fit
      if (engine.video) engine.video.style.objectFit = objectFit
      if (engine.stage.firstElementChild && engine.stage.firstElementChild.tagName === 'IMG') engine.stage.firstElementChild.style.objectFit = objectFit
    }
    function applyPlayerColor(status) {
      if (!engine.player || !status?.current) return
      const options = optionsFor(status, status.current.id)
      const color = options.color ?? status.current.schemeColor
      if (!color || color === engine.appliedColor) return
      try { engine.player.setProperties({ schemecolor: options.color ?? hexToWeColor(color) }); engine.appliedColor = color } catch { /* older scene renderer */ }
    }
    function desiredPaused(status) {
      if (status?.current && optionsFor(status, status.current.id).paused) return true
      if (document.hidden || document.visibilityState === 'hidden') return true
      try { if (typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return true } catch { /* ignore */ }
      return false
    }
    function syncPlayback(status) {
      if (!status) return
      const paused = desiredPaused(status)
      if (engine.player) { try { paused ? engine.player.pause() : engine.player.resume() } catch { /* ignore */ } }
      if (engine.video) { if (paused) { try { engine.video.pause() } catch { /* ignore */ } } else { const pending = engine.video.play(); if (pending && typeof pending.catch === 'function') pending.catch(() => {}) } }
    }
    function adoptSample(seq, sample) {
      if (seq !== engine.seq || !engine.active || !sample) return
      if (typeof sample.lum === 'number') engine.lum = sample.lum
      if (sample.accent && engine.builtKey) engine.accent = { key: engine.builtKey, color: sample.accent }
      const latest = statusStore.get()
      if (latest) { applyAppearance(latest); applyTokens(latest) }
    }
    function showPreview(status, reason) {
      if (!engine.stage || !engine.active) return
      const seq = engine.seq
      if (engine.player) { try { engine.player.destroy({ releasePkgCache: true }) } catch { /* ignore */ } engine.player = null }
      if (engine.video) { try { engine.video.pause(); engine.video.remove() } catch { /* ignore */ } engine.video = null }
      const current = status.current
      const old = engine.stage.querySelector('img.dshw-bg-media')
      if (old) old.remove()
      const image = document.createElement('img')
      image.className = 'dshw-bg-media'; image.alt = ''; image.decoding = 'async'; image.src = previewUrl(current)
      engine.stage.append(image)
      engine.kind = 'preview'; engine.loading = false; engine.error = reason || 'preview'; engine.fallback = true
      setBgState({ loading: false, error: engine.error, fallback: true, kind: 'preview' })
      const latest = () => statusStore.get() || status
      applyAppearance(latest()); syncPlayback(latest())
      image.onload = () => {
        if (seq !== engine.seq || !engine.active) return
        adoptSample(seq, sampleElement(image))
      }
    }
    /**
     * A replacement Scene/Web request arriving while WebWallGL.mount() is
     * still pending must not start a second mount. WebWallGL has no public
     * cancellation hook, so keep one mount in flight, show the newest preview
     * immediately, and start only that newest target after the old mount
     * settles and is destroyed.
     */
    function showSwitchingPreview(status) {
      const current = status?.current
      if (!current || !engine.layer) return
      let stage = engine.stage
      if (!stage) {
        stage = document.createElement('div')
        stage.className = 'dshw-bg-stage'
        engine.layer.insertBefore(stage, engine.veil)
        engine.stage = stage
      }
      if (engine.video) { try { engine.video.pause(); engine.video.remove() } catch { /* ignore */ } engine.video = null }
      const old = stage.querySelector('img.dshw-bg-media')
      if (old) old.remove()
      const image = document.createElement('img')
      image.className = 'dshw-bg-media'; image.alt = ''; image.decoding = 'async'; image.src = previewUrl(current)
      const options = optionsFor(status, current.id)
      image.style.objectFit = options.fit === 'contain' ? 'contain' : options.fit === 'stretch' ? 'fill' : 'cover'
      stage.append(image)
      engine.kind = 'preview'; engine.loading = false; engine.error = null; engine.fallback = false
      setBgState({ loading: false, error: null, fallback: false, kind: 'preview', detail: null })
      applyAppearance(status)
    }
    function finishWebTask(token) {
      if (engine.webTask !== token) return
      engine.webBusy = false
      engine.webTargetKey = null
      const pending = engine.pendingRebuild
      engine.pendingRebuild = null
      if (!pending || engine.disposed || !engine.active) return
      const latest = statusStore.get() || pending.status
      const current = latest?.current
      const disabled = !latest || !latest.settings?.enabled || !current || current.missing || !latest.supported
        || blockedReason() !== null
      if (disabled) return
      const key = `${current.id}|${current.media?.rev || current.previewRev || ''}|${buildModeKey(latest, current)}`
      if (key !== pending.key) {
        engine.builtKey = null
        syncBackground(latest)
        return
      }
      void rebuildBackground(latest, key)
    }
    function rebuildBackground(status, key) {
      const media = status?.current?.media
      if (media?.kind === 'scene' || media?.kind === 'web') {
        if (engine.webBusy) {
          if (engine.pendingRebuild?.key === key) return Promise.resolve()
          if (!engine.pendingRebuild && engine.webTargetKey === key) return Promise.resolve()
          engine.pendingRebuild = { status, key }
          engine.builtKey = null
          // Invalidate the in-progress worker immediately. It will destroy a
          // late player on resolution and must not publish its status.
          engine.seq += 1
          try { engine.abort?.abort() } catch { /* ignore */ }
          showSwitchingPreview(status)
          return Promise.resolve()
        }
        engine.webTask += 1
        const token = engine.webTask
        engine.webBusy = true
        engine.webTargetKey = key
        engine.builtKey = null
        return rebuildBackgroundWorker(status, key).then(() => {
          if (engine.webTask === token && engine.active && !engine.disposed && !engine.pendingRebuild && engine.webTargetKey === key) engine.builtKey = key
        }, error => {
          if (engine.webTask === token && engine.active && !engine.disposed && !engine.pendingRebuild) {
            engine.error = errorMessage(error)
            setBgState({ loading: false, error: engine.error, fallback: false, kind: media.kind })
            engine.builtKey = key
          }
        }).finally(() => finishWebTask(token))
      }
      engine.pendingRebuild = null
      return rebuildBackgroundWorker(status, key)
    }
    async function rebuildBackgroundWorker(status, key) {
      const seq = ++engine.seq
      teardownStage()
      const abort = new AbortController()
      engine.abort = abort
      const current = status.current
      const media = current.media
      if (media?.kind !== 'scene' && media?.kind !== 'web') engine.builtKey = key
      engine.lum = 0.35; engine.accent = null; engine.error = null; engine.fallback = false
      engine.loading = true
      setBgState({ loading: true, error: null, fallback: false, kind: media?.kind || 'preview', detail: null })
      try { ensureLayer() } catch (error) { engine.error = errorMessage(error); setBgState({ loading: false, error: engine.error, fallback: false }); return }
      const stage = document.createElement('div')
      stage.className = 'dshw-bg-stage'
      engine.layer.insertBefore(stage, engine.veil)
      engine.stage = stage
      applyAppearance(status)
      const alive = () => seq === engine.seq && engine.active && engine.stage === stage
      const latest = () => statusStore.get() || status
      const settled = () => {
        if (!alive()) return
        engine.loading = false
        setBgState({ loading: false, error: null, fallback: false, detail: null })
        applyAppearance(latest()); applyPlayerColor(latest()); syncPlayback(latest())
      }
      if (!media) { showPreview(status, 'no media entry'); return }
      if (media.kind === 'web') {
        const trust = trustFor(status, current.id)
        if (trust.scripts === 'stale') { showPreview(status, 'web-stale'); return }
        if (trust.scripts !== 'active') { showPreview(status, 'web-no-trust'); return }
      }
      if (media.kind === 'scene' || media.kind === 'web') {
        let WebWallGL
        try { WebWallGL = await loadWebWallGL() } catch (error) { if (alive()) showPreview(status, 'WebWallGL script: ' + errorMessage(error)); return }
        if (!alive()) return
        const base = assetBase(current.id)
        let source = null
        let sourceProblem = ''
        let sourceFatal = false
        if (media.kind === 'scene') {
          try {
            const projectResponse = await fetch(`${base}/project.json`, { credentials: 'same-origin', signal: abort.signal })
            const project = projectResponse.ok ? await projectResponse.json() : null
            // The DSH web server stalls on multi-megabyte un-ranged streams in this
            // Electron build; small byte ranges are reliable and keep memory low.
            const CHUNK = 262144
            const first = await fetch(`${base}/scene.pkg`, { credentials: 'same-origin', signal: abort.signal, headers: { Range: `bytes=0-${CHUNK - 1}` } })
            if (!first.ok) throw new Error(`HTTP ${first.status}`)
            const contentRange = first.headers.get('content-range') || ''
            const totalMatch = /\/(\d+)$/.exec(contentRange)
            const total = totalMatch ? Number(totalMatch[1]) : Number(first.headers.get('content-length') || 0)
            if (!Number.isFinite(total) || total <= 0) throw new Error('missing scene.pkg length')
            if (total > MAX_SCENE_BYTES) { sourceFatal = true; throw new Error('scene-too-large') }
            const firstBytes = new Uint8Array(await first.arrayBuffer())
            setBgState({ detail: `scene.pkg ${Math.round(firstBytes.length / total * 100)}%` })
            if (firstBytes.length >= total) {
              source = WebWallGL.bytesSource(firstBytes.buffer.slice(0, total), project, `dshw:${current.id}:${media.rev}`)
            } else {
              const bytes = new Uint8Array(total)
              bytes.set(firstBytes, 0)
              let offset = firstBytes.length
              while (offset < total) {
                const end = Math.min(total - 1, offset + CHUNK - 1)
                const part = await fetch(`${base}/scene.pkg`, { credentials: 'same-origin', signal: abort.signal, headers: { Range: `bytes=${offset}-${end}` } })
                if (part.status !== 206) throw new Error(`range HTTP ${part.status} at ${offset}`)
                const chunk = new Uint8Array(await part.arrayBuffer())
                if (chunk.length === 0) throw new Error('empty scene.pkg chunk')
                bytes.set(chunk, offset)
                offset += chunk.length
                setBgState({ detail: `scene.pkg ${Math.round(offset / total * 100)}%` })
                if (!alive()) return
              }
              source = WebWallGL.bytesSource(bytes.buffer, project, `dshw:${current.id}:${media.rev}`)
            }
          } catch (error) {
            if (!alive()) return
            sourceProblem = errorMessage(error)
          }
        }
        if (!alive()) return
        if (sourceFatal) { showPreview(status, sourceProblem === 'scene-too-large' ? 'scene-too-large' : 'scene-source-unavailable'); return }
        if (!source) source = WebWallGL.httpSource(base)
        let player
        try {
          const initial = optionsFor(status, current.id)
          const renderDpr = normalizeDpr()
          engine.dpr = renderDpr
          const options = {
            source,
            scripts: trustActive(status, current.id, 'scripts'), fit: 'cover', fps: 60, volume: 0, audio: null, autoplay: true,
            localAssets: 'off', webSandbox: 'strict', mountTimeoutMs: 45000,
            renderDpr, videoTexScale: 1, quality: { ...WEBWALL_QUALITY }, autoQuality: false,
          }
          if (initial.color) options.properties = { schemecolor: hexToWeColor(initial.color) }
          player = await WebWallGL.mount(stage, options)
        } catch (error) {
          if (alive()) {
            const inst = error?.instance
            let extra = ` stage=${stage.clientWidth}x${stage.clientHeight} children=${stage.children.length}`
            try { if (inst) extra += ` info=${JSON.stringify(inst.info)} stats=${JSON.stringify(inst.stats)}` } catch { /* ignore */ }
            showPreview(status, 'WebWallGL mount: ' + String(error?.message || error?.name || error) + extra + (sourceProblem ? ` source=${sourceProblem}` : ''))
          }
          return
        }
        if (!alive()) { try { player.destroy({ releasePkgCache: true }) } catch { /* ignore */ } return }
        engine.player = player; engine.kind = media.kind; engine.builtKey = key
        settled()
        try {
          if (typeof player.captureAsync === 'function') {
            const dataUrl = await player.captureAsync(64)
            if (typeof dataUrl === 'string' && dataUrl.startsWith('data:') && alive()) {
              const sample = await sampleDataUrl(dataUrl)
              if (alive()) adoptSample(seq, sample)
            }
          }
        } catch { /* keep conservative brightness */ }
        return
      }
      if (media.kind === 'video') {
        const video = document.createElement('video')
        video.className = 'dshw-bg-media'; video.muted = true; video.defaultMuted = true; video.loop = true; video.playsInline = true
        video.setAttribute('playsinline', ''); video.preload = 'auto'; video.src = assetUrl(current.id, media.file)
        engine.video = video; engine.kind = 'video'; stage.append(video); applyAppearance(status)
        let done = false
        const onReady = () => {
          if (done || !alive()) return
          done = true
          adoptSample(seq, sampleElement(video))
          settled()
        }
        video.addEventListener('loadeddata', onReady, { once: true })
        // A decode error can also happen after the first frame; it must still
        // replace the frozen/broken video with the preview image.
        video.addEventListener('error', () => { if (alive()) showPreview(status, 'video failed to load') }, { once: true })
        video.load()
        return
      }
      if (media.kind === 'image') {
        const image = document.createElement('img')
        image.className = 'dshw-bg-media'; image.alt = ''; image.decoding = 'async'; image.src = assetUrl(current.id, media.file)
        engine.kind = 'image'; stage.append(image); applyAppearance(status)
        let done = false
        image.onload = () => { if (done || !alive()) return; done = true; adoptSample(seq, sampleElement(image)); settled() }
        image.onerror = () => { if (alive()) showPreview(status, 'image failed to load') }
        return
      }
      showPreview(status, 'unsupported wallpaper type')
    }
    function clearBackground() {
      engine.seq += 1
      engine.pendingRebuild = null
      teardownStage()
      engine.builtKey = null; engine.active = false; engine.status = null; engine.error = null; engine.fallback = false
      setBgState({ loading: false, error: null, fallback: false, kind: null })
      dropTokens()
      clearRegionStyle()
      if (engine.layer) { engine.layer.remove(); engine.layer = null; engine.veil = null }
      deactivateBase()
    }
    /** Apply whatever the current status says should be behind DSH. */
    function syncBackground(status) {
      if (!status || engine.disposed) return
      engine.status = status
      const current = status.current
      const disabled = !status.settings.enabled || !current || current.missing || blockedReason() !== null || !status.supported
      if (disabled) { if (engine.active || engine.builtKey !== null) clearBackground(); return }
      engine.active = true
      const scheme = themeScheme()
      ensureLayer(); activateBase(scheme); applyTokens(status); markRegions(); applyRegionStyle(status); scheduleReadableFallback()
      const scriptsKey = buildModeKey(status, current)
      const key = `${current.id}|${current.media?.rev || current.previewRev || ''}|${scriptsKey}`
      if (engine.builtKey !== key) { void rebuildBackground(status, key); return }
      applyAppearance(status); applyPlayerColor(status); syncPlayback(status)
    }
    let statusInFlight = null
    async function refreshStatus(force = false) {
      if (statusInFlight && !force) return statusInFlight
      if (statusStore.get() && document.visibilityState === 'hidden') return
      statusInFlight = (async () => {
        try {
          const next = await api(ROUTES.status)
          const previous = statusStore.get()
          if (!previous || (next.revision ?? 0) >= (previous.revision ?? 0)) {
            const merged = mergeLocalDrafts(next)
            statusStore.set(merged)
            healthStore.set({ statusError: null, health: null })
            syncBackground(merged)
          }
          return next
        } catch (error) {
          if (!statusStore.get()) {
            let health = null
            try { health = await api(ROUTES.health, { timeoutMs: 4000 }) } catch { /* server unreachable */ }
            healthStore.set({ statusError: errorMessage(error), health })
          }
          return statusStore.get()
        } finally { statusInFlight = null }
      })()
      return statusInFlight
    }
    function acceptStatus(next) {
      const previous = statusStore.get()
      if (previous && (next.revision ?? 0) < (previous.revision ?? 0)) return previous
      const merged = mergeLocalDrafts(next)
      statusStore.set(merged)
      syncBackground(merged)
      return merged
    }
    async function loadLibrary(force = false) {
      libraryStore.set(previous => ({ ...previous, loading: true, error: null }))
      try {
        const data = force ? await api(ROUTES.rescan, { method: 'POST', body: {} }) : await api(ROUTES.library)
        libraryStore.set({ data, loading: false, error: null, loaded: true })
        if (force) { await refreshStatus(true) }
        return data
      } catch (error) {
        libraryStore.set(previous => ({ ...previous, loading: false, error: localizedError(error) }))
        return null
      }
    }
    let mutationSerial = Promise.resolve()
    /** Serialize client mutations so responses are accepted in request order. */
    function enqueueMutation(task) {
      const run = mutationSerial.then(task, task)
      mutationSerial = run.then(() => {}, () => {})
      return run
    }
    async function saveSettings(patch, options = {}) {
      return enqueueMutation(async () => {
        try {
          const next = await api(ROUTES.settings, { method: 'POST', body: patch })
          acceptStatus(next)
          return next
        } catch (error) {
          if (options.silent !== true) toast(options.errorPrefix ? `${options.errorPrefix}${localizedError(error)}` : localizedError(error), true)
          throw error
        }
      })
    }
    let transparencyDraft = null
    let transparencyDraftSeq = 0
    let transparencyTimer = null
    let globalDraft = null
    let globalDraftSeq = 0
    let globalDraftTimer = null
    /** Keep optimistic drafts visible until their own save response is accepted. */
    function mergeLocalDrafts(next) {
      if (!next) return next
      const settings = mergePendingSettings(next.settings, transparencyDraft, optionDrafts, globalDraft)
      return settings === next.settings ? next : { ...next, settings }
    }
    function flushTransparencyDraft() {
      if (transparencyTimer) { clearTimeout(transparencyTimer); transparencyTimer = null }
      if (!transparencyDraft) return
      const seq = transparencyDraftSeq
      const draft = { ...transparencyDraft }
      // Do not clear the optimistic draft here. It stays overlaid on every
      // status response until the POST for this exact edit settles.
      saveSettings({ transparency: draft }, { silent: true }).then(next => {
        if (transparencyDraftSeq !== seq) return
        transparencyDraft = null
        // Re-apply the authoritative, normalized server value now that the
        // draft no longer needs to protect this edit.
        if (next) acceptStatus(next)
      }, error => {
        if (transparencyDraftSeq === seq) transparencyDraft = null
        toast(localizedError(error), true)
        void refreshStatus()
      })
    }
    function previewTransparency(patch) {
      const current = statusStore.get()
      if (!current || !current.settings) return
      transparencyDraftSeq += 1
      transparencyDraft = { ...(transparencyDraft || {}), ...patch }
      const next = {
        ...current,
        settings: { ...current.settings, transparency: { ...transparencyFor(current.settings), ...patch } },
      }
      statusStore.set(next)
      if (engine.active) { applyAppearance(next); applyTokens(next) }
      if (transparencyTimer) clearTimeout(transparencyTimer)
      transparencyTimer = setTimeout(flushTransparencyDraft, 160)
    }
    function flushGlobalDraft() {
      if (globalDraftTimer) { clearTimeout(globalDraftTimer); globalDraftTimer = null }
      if (!globalDraft) return
      const seq = globalDraftSeq
      const draft = { ...globalDraft }
      saveSettings(draft, { silent: true }).then(next => {
        if (globalDraftSeq !== seq) return
        globalDraft = null
        if (next) acceptStatus(next)
      }, error => {
        if (globalDraftSeq === seq) globalDraft = null
        toast(localizedError(error), true)
        void refreshStatus()
      })
    }
    function previewGlobalDim(value) {
      const current = statusStore.get()
      if (!current || !current.settings) return
      globalDraftSeq += 1
      globalDraft = { dim: value }
      const next = { ...current, settings: mergePendingSettings(current.settings, transparencyDraft, optionDrafts, globalDraft) }
      statusStore.set(next)
      if (engine.active) { applyAppearance(next); applyTokens(next) }
      if (globalDraftTimer) clearTimeout(globalDraftTimer)
      globalDraftTimer = setTimeout(flushGlobalDraft, 160)
    }
    function saveWallpaperOptions(id, patch) {
      return enqueueMutation(async () => {
        try { const next = await api(ROUTES.options, { method: 'POST', body: { id, patch } }); acceptStatus(next) }
        catch (error) { toast(localizedError(error), true) }
      })
    }
    const optionDrafts = new Map()
    let optionDraftSeq = 0
    let optionFlushTimer = null
    async function saveQueuedWallpaperOptions(id, snapshot) {
      return enqueueMutation(async () => {
        try {
          const next = await api(ROUTES.options, { method: 'POST', body: { id, patch: snapshot.patch } })
          const pending = optionDrafts.get(id)
          if (pending && pending.seq === snapshot.seq) optionDrafts.delete(id)
          acceptStatus(next)
        } catch (error) {
          const pending = optionDrafts.get(id)
          if (pending && pending.seq === snapshot.seq) optionDrafts.delete(id)
          toast(localizedError(error), true)
          void refreshStatus()
        }
      })
    }
    function flushOptionDrafts() {
      if (optionFlushTimer) { clearTimeout(optionFlushTimer); optionFlushTimer = null }
      if (optionDrafts.size === 0) return
      // Keep optionDrafts intact: they protect both the preview and every
      // controlled slider while one or more writes are in flight.
      const batch = [...optionDrafts.entries()].map(([id, entry]) => [id, { patch: { ...entry.patch }, seq: entry.seq }])
      for (const [id, snapshot] of batch) void saveQueuedWallpaperOptions(id, snapshot)
    }
    /** Coalesce slider/drag updates per wallpaper; the last value always wins. */
    function queueWallpaperOptions(id, patch) {
      const previous = optionDrafts.get(id)
      optionDraftSeq += 1
      optionDrafts.set(id, { patch: { ...(previous?.patch || {}), ...patch }, seq: optionDraftSeq })
      const current = statusStore.get()
      if (current) {
        const merged = mergeLocalDrafts(current)
        statusStore.set(merged)
        if (engine.active) { applyAppearance(merged); applyTokens(merged) }
      }
      if (optionFlushTimer) return
      optionFlushTimer = setTimeout(flushOptionDrafts, 140)
    }
    function setWallpaperTrust(id, capability, allowed, expectedRev) {
      return enqueueMutation(async () => {
        try {
          const body = { id, capability, allowed }
          if (typeof expectedRev === 'string') body.expectedRev = expectedRev
          const next = await api(ROUTES.trust, { method: 'POST', body })
          acceptStatus(next)
          return next
        } catch (error) {
          toast(localizedError(error), true)
          if (error?.code === 'content-changed') {
            void loadLibrary(true)
            void refreshStatus(true)
          }
          return null
        }
      })
    }
    async function selectWallpaper(id) {
      return enqueueMutation(async () => {
        try { const next = await api(ROUTES.select, { method: 'POST', body: { id } }); acceptStatus(next); return next }
        catch (error) { toast(localizedError(error), true); return null }
      })
    }
    function startController(ctx) {
      try { runtime.theme = ctx.theme ?? ctx.get('theme') ?? null } catch { runtime.theme = null }
      try { runtime.timer = ctx.timer ?? ctx.get('timer') ?? null } catch { runtime.timer = null }
      try { runtime.uiWorkspace = ctx.uiWorkspace ?? ctx.get('uiWorkspace') ?? null } catch { runtime.uiWorkspace = null }
      try { runtime.layout = ctx.layout ?? ctx.get?.('layout') ?? null } catch { runtime.layout = null }
      engine.disposed = false
      const bgStyle = document.createElement('style')
      bgStyle.setAttribute('data-dsh-wallpaper', 'background')
      document.head.append(bgStyle)
      engine.bgStyle = bgStyle
      const regionStyle = document.createElement('style')
      regionStyle.setAttribute('data-dsh-wallpaper', 'regions')
      document.head.append(regionStyle)
      engine.regionStyle = regionStyle
      engine.regionSig = null
      if (typeof MutationObserver === 'function' && document.body) {
        const regionObserver = new MutationObserver(() => {
          if (!engine.active) return
          scheduleRegionMark()
        })
        regionObserver.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden', 'open', 'role', 'aria-modal', 'aria-hidden'] })
        engine.regionObserver = regionObserver
      }
      let blockerObserver = null
      const recheckBlockers = () => {
        const status = statusStore.get()
        if (!status) return
        // syncBackground is idempotent while blocked, tears down when a
        // conflicting skin appears, and restores when it disappears.
        syncBackground(status)
      }
      if (typeof MutationObserver === 'function' && document.body) {
        blockerObserver = new MutationObserver(recheckBlockers)
        blockerObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-dsh-skin'] })
        blockerObserver.observe(document.body, { attributes: true, attributeFilter: ['data-we-wallpaper'] })
      }
      let transparencyQuery = null
      let motionQuery = null
      const onMotionPreference = () => { const status = statusStore.get(); if (status) syncPlayback(status) }
      try {
        if (typeof window.matchMedia === 'function') {
          transparencyQuery = window.matchMedia('(prefers-reduced-transparency: reduce)')
          motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)')
          transparencyQuery.addEventListener?.('change', recheckBlockers)
          motionQuery.addEventListener?.('change', onMotionPreference)
        }
      } catch { /* matchMedia optional */ }

      const onVisibility = () => {
        const status = statusStore.get()
        if (document.visibilityState === 'visible') { void refreshStatus(); if (status) syncPlayback(status) }
        else if (status) syncPlayback(status)
      }
      const onFocus = () => { void refreshStatus() }
      const onResize = () => {
        const status = statusStore.get()
        if (!status || !engine.active) return
        const nextDpr = normalizeDpr()
        if (engine.player && engine.dpr !== nextDpr && typeof engine.player.setRenderDpr === 'function') {
          try { engine.player.setRenderDpr(nextDpr); engine.dpr = nextDpr } catch { /* older renderer */ }
        }
        applyAppearance(status)
      }
      document.addEventListener('visibilitychange', onVisibility)
      window.addEventListener('focus', onFocus)
      window.addEventListener('resize', onResize)
      const onTheme = () => {
        const status = statusStore.get()
        if (!status || !engine.active) return
        const scheme = themeScheme(); activateBase(scheme); applyAppearance(status)
      }
      let offTheme = null
      try { offTheme = ctx.on('theme/change', onTheme) } catch { offTheme = null }
      const tick = () => { void refreshStatus() }
      const stopPolling = runtime.timer ? runtime.timer.interval(tick, POLL_MS) : (() => { const id = setInterval(tick, POLL_MS); return () => clearInterval(id) })()
      void refreshStatus()
      return () => {
        engine.disposed = true
        stopPolling()
        document.removeEventListener('visibilitychange', onVisibility)
        window.removeEventListener('focus', onFocus)
        window.removeEventListener('resize', onResize)
        if (offTheme) offTheme()
        if (blockerObserver) { try { blockerObserver.disconnect() } catch { /* ignore */ } blockerObserver = null }
        try { transparencyQuery?.removeEventListener?.('change', recheckBlockers) } catch { /* ignore */ }
        try { motionQuery?.removeEventListener?.('change', onMotionPreference) } catch { /* ignore */ }
        // Best-effort flush of the final few milliseconds of slider edits before
        // the plugin is unloaded/reloaded; keepalive requests survive teardown.
        if (transparencyTimer) { clearTimeout(transparencyTimer); transparencyTimer = null }
        if (transparencyDraft) {
          const draft = { ...transparencyDraft }; transparencyDraft = null
          try { void fetch(ROUTES.settings, { method: 'POST', credentials: 'same-origin', keepalive: true, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ transparency: draft }) }).catch(() => {}) } catch { /* ignore */ }
        }
        if (optionFlushTimer) { clearTimeout(optionFlushTimer); optionFlushTimer = null }
        if (optionDrafts.size > 0) {
          const batch = [...optionDrafts.entries()].map(([id, entry]) => [id, { ...entry.patch }]); optionDrafts.clear()
          for (const [wallpaperId, draft] of batch) {
            try { void fetch(ROUTES.options, { method: 'POST', credentials: 'same-origin', keepalive: true, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: wallpaperId, patch: draft }) }).catch(() => {}) } catch { /* ignore */ }
          }
        }
        if (globalDraftTimer) { clearTimeout(globalDraftTimer); globalDraftTimer = null }
        if (globalDraft) {
          const draft = { ...globalDraft }; globalDraft = null
          try { void fetch(ROUTES.settings, { method: 'POST', credentials: 'same-origin', keepalive: true, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(draft) }).catch(() => {}) } catch { /* ignore */ }
        }
        clearBackground()
        if (engine.regionMarkTimer) { clearTimeout(engine.regionMarkTimer); engine.regionMarkTimer = null }
        if (engine.readableFallbackTimer) { clearTimeout(engine.readableFallbackTimer); engine.readableFallbackTimer = null }
        if (engine.regionObserver) { try { engine.regionObserver.disconnect() } catch { /* ignore */ } engine.regionObserver = null }
        regionStyle.remove(); engine.regionStyle = null; engine.regionSig = null
        bgStyle.remove(); engine.bgStyle = null
        if (toastTimer) { clearTimeout(toastTimer); toastTimer = null }
      }
    }

    // ------------------------------------------------------------------
    // UI
    // ------------------------------------------------------------------
    const CheckIcon = ({ size = 14 }) => h('svg', { viewBox: '0 0 16 16', width: size, height: size, 'aria-hidden': true },
      h('path', { d: 'M3.5 8.5l3 3 6-6.5', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round' }))
    const PictureIcon = ({ size = 16 }) => h('svg', { viewBox: '0 0 20 20', width: size, height: size, 'aria-hidden': true, fill: 'none', stroke: 'currentColor', strokeWidth: 1.6 },
      h('rect', { x: 2.5, y: 3.5, width: 15, height: 13, rx: 2.6 }), h('path', { d: 'M3.5 14l4.2-4.1 3 3 2.4-2.3 3.4 3.4', strokeLinecap: 'round', strokeLinejoin: 'round' }), h('circle', { cx: 13.3, cy: 7.2, r: 1.15, fill: 'currentColor', stroke: 'none' }))
    function WallpaperIcon({ size = 18, active = false }) {
      return h('span', { 'aria-hidden': true, style: { display: 'inline-flex', color: active ? 'currentColor' : 'inherit' } }, h(PictureIcon, { size }))
    }
    function Switch({ checked, onChange, label, disabled = false, describedBy = null }) {
      return h('button', { type: 'button', role: 'switch', 'aria-checked': checked, 'aria-label': label, 'aria-describedby': describedBy || undefined, disabled, className: `dshw-switch${checked ? ' on' : ''}`, onClick: () => { if (!disabled) onChange(!checked) } }, h('span', { className: 'dshw-switch-knob' }))
    }
    function Field({ label, hint, hintId = null, children }) {
      return h('div', { className: 'dshw-field-wrap' }, h('div', { className: 'dshw-field' }, label ? h('span', { className: 'dshw-label' }, label) : null, children), hint ? h('div', { className: 'dshw-hint', id: hintId || undefined }, hint) : null)
    }
    function Toast() {
      const value = useStore(toastStore)
      if (!value) return null
      return h('div', { role: value.error ? 'alert' : 'status', 'aria-atomic': 'true', className: `dshw-toast${value.error ? ' error' : ''}` }, value.text)
    }

    async function pickFolder(t) {
      try {
        if (runtime.uiWorkspace && typeof runtime.uiWorkspace.pickDirectory === 'function') {
          const picked = await runtime.uiWorkspace.pickDirectory()
          return typeof picked === 'string' && picked.trim().length > 0 ? picked : null
        }
      } catch (error) { toast(localizedError(error), true); return null }
      const manual = typeof window.prompt === 'function' ? window.prompt(t('setting.manual-path')) : null
      return typeof manual === 'string' && manual.trim().length > 0 ? manual.trim() : null
    }

    /** Keep keyboard focus inside an open plugin modal and restore it on close. */
    function useModalFocus(modalRef, active) {
      useEffect(() => {
        if (!active || !modalRef.current) return
        const previous = document.activeElement
        const focusables = () => {
          try {
            return [...modalRef.current.querySelectorAll('button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),a[href],[tabindex]:not([tabindex="-1"])')]
          } catch { return [] }
        }
        const timer = setTimeout(() => {
          const list = focusables()
          const preferred = list.find(node => node.getAttribute && node.getAttribute('data-dshw-autofocus') === 'true') || list[0] || modalRef.current
          try { preferred?.focus?.() } catch { /* ignore */ }
        }, 30)
        const onKey = event => {
          if (event.key !== 'Tab') return
          const list = focusables()
          if (list.length === 0) { event.preventDefault(); return }
          const first = list[0], last = list[list.length - 1]
          const inside = modalRef.current.contains(document.activeElement)
          // Another layer above us (for example DSH Settings) owns the focus.
          // Never pull Tab back into an underlying plugin modal.
          if (!inside) return
          if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus() }
          else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus() }
        }
        document.addEventListener('keydown', onKey, true)
        return () => {
          clearTimeout(timer)
          document.removeEventListener('keydown', onKey, true)
          try { if (previous && typeof previous.focus === 'function' && document.contains(previous)) previous.focus() } catch { /* ignore */ }
        }
      }, [active])
    }

    function DetailPanel({ t, status, item, onClose, onRemove, onRequestTrust, panelRef }) {
      const settings = status.settings
      const options = { ...DEFAULT_OPTIONS, ...(settings.wallpapers?.[item.id] ?? {}) }
      const trust = trustFor(status, item.id)
      const current = settings.currentId === item.id && settings.enabled
      const declaredColor = item.schemeColor || null
      const dynamic = item.type === 'scene' || item.type === 'video' || item.type === 'web'
      const save = patch => { queueWallpaperOptions(item.id, patch) }
      const saveLive = patch => queueWallpaperOptions(item.id, patch)
      const resetLook = () => save({ color: null, blur: 0, fit: 'cover', zoom: 1, positionX: 50, positionY: 50, veilMode: 'inherit', autoVeil: false, dim: 0 })
      const previewRef = useRef(null)
      const dragRef = useRef(null)
      const fit = options.fit
      const customVeil = options.veilMode === 'custom'
      const inheritedVeil = { autoVeil: Boolean(settings.autoVeil), dim: Number(settings.dim) || 0 }
      const veilValues = customVeil ? { autoVeil: Boolean(options.autoVeil), dim: Number(options.dim) || 0 } : inheritedVeil
      const onPointerDown = event => {
        if (fit !== 'position') return
        try { event.currentTarget.setPointerCapture(event.pointerId) } catch { /* ignore */ }
        dragRef.current = { x: event.clientX, y: event.clientY, px: options.positionX, py: options.positionY }
      }
      const onPointerMove = event => {
        const start = dragRef.current; if (!start || !previewRef.current) return
        const rect = previewRef.current.getBoundingClientRect()
        if (rect.width <= 0 || rect.height <= 0) return
        const nx = Math.max(0, Math.min(100, start.px - (event.clientX - start.x) * 180 / rect.width / Math.max(1, options.zoom)))
        const ny = Math.max(0, Math.min(100, start.py - (event.clientY - start.y) * 180 / rect.height / Math.max(1, options.zoom)))
        saveLive({ positionX: Math.round(nx * 10) / 10, positionY: Math.round(ny * 10) / 10 })
      }
      const onPointerUp = event => { dragRef.current = null; try { event.currentTarget.releasePointerCapture(event.pointerId) } catch { /* ignore */ } }
      const grantButton = (capability, label, disabled = false, describedBy = null) => h('button', {
        type: 'button', className: 'dshw-btn dshw-small', disabled, 'aria-describedby': describedBy || undefined, onClick: () => onRequestTrust(item.id, capability, true),
      }, label)
      return h('aside', { ref: panelRef, className: 'dshw-detail', 'aria-label': item.title, tabIndex: -1 },
        h('div', { className: 'dshw-detail-head' },
          h('h3', { className: 'dshw-detail-title' }, item.title),
          onClose ? h('button', { type: 'button', className: 'dshw-btn dshw-small dshw-detail-close', 'aria-label': t('setting.close'), title: t('setting.close'), onClick: onClose }, '×') : null),
        h('div', { className: 'dshw-detail-preview-wrap' },
          h('img', {
            ref: previewRef, className: 'dshw-detail-preview', src: previewUrl(item), alt: '', draggable: false,
            onPointerDown, onPointerMove, onPointerUp, onPointerCancel: onPointerUp,
            style: { cursor: fit === 'position' ? 'grab' : 'default', objectFit: fit === 'contain' ? 'contain' : fit === 'stretch' ? 'fill' : 'cover', transform: transformFor(options) },
          })),
        h('div', { className: 'dshw-detail-body' },
          h('div', { className: 'dshw-muted' }, `${t('library.detail.type')}: ${typeLabel(t, item.type)} · ${t('library.detail.rating')}: ${item.rating || '—'}`),
          item.description ? h('p', { className: 'dshw-desc' }, item.description) : null,
          h('div', { className: 'dshw-muted' }, `${t('library.detail.id')}: ${item.workshopId || item.id}`),
          h('button', { type: 'button', className: `dshw-btn dshw-btn-block${current ? '' : ' dshw-primary'}`, disabled: current, onClick: () => void selectWallpaper(item.id) }, current ? t('library.applied') : t('library.apply')),
          dynamic ? h(Field, { label: t('detail.paused'), hint: t('detail.paused.hint') },
            h(Switch, { checked: Boolean(options.paused), label: t('detail.paused'), onChange: value => save({ paused: value }) })) : null,
          item.type === 'scene' ? h('div', { className: 'dshw-trust-block' },
            h('div', { className: 'dshw-subhead' }, t('detail.scripts')),
            h('div', { className: 'dshw-trust-row' },
              h('span', { className: `dshw-trust-badge ${trust.scripts === 'active' ? 'ok' : trust.scripts === 'stale' ? 'warn' : ''}` }, trust.scripts === 'active' ? t('detail.trust.sceneOn') : trust.scripts === 'stale' ? t('detail.trust.stale') : t('detail.trust.sceneOff')),
              trust.scripts === 'active'
                ? h('button', { type: 'button', className: 'dshw-btn dshw-small', onClick: () => onRequestTrust(item.id, 'scripts', false) }, t('trust.revoke'))
                : grantButton('scripts', t('trust.confirm.grant'), false, 'dshw-scene-scripts-hint')),
            h('div', { className: 'dshw-hint', id: 'dshw-scene-scripts-hint' }, t('detail.scripts.hint'))) : null,
          item.type === 'web' ? h('div', { className: 'dshw-trust-block' },
            h('div', { className: 'dshw-subhead' }, t('detail.web.scripts')),
            h('div', { className: 'dshw-trust-row' },
              h('span', { className: `dshw-trust-badge ${trust.scripts === 'active' ? 'ok' : trust.scripts === 'stale' ? 'warn' : ''}` }, trust.scripts === 'active' ? t('detail.web.trusted') : trust.scripts === 'stale' ? t('detail.trust.stale') : t('detail.web.untrusted')),
              trust.scripts === 'active'
                ? h('button', { type: 'button', className: 'dshw-btn dshw-small', onClick: () => onRequestTrust(item.id, 'scripts', false) }, t('trust.revoke'))
                : grantButton('scripts', t('trust.confirm.grant'), Boolean(item.webIssue), item.webIssue ? 'dshw-web-scripts-hint dshw-web-issue-hint' : 'dshw-web-scripts-hint')),
            item.webIssue ? h('div', { className: 'dshw-hint dshw-web-issue', role: 'note', id: 'dshw-web-issue-hint' }, t(`webIssue.${item.webIssue}`)) : null,
            h('div', { className: 'dshw-hint', id: 'dshw-web-scripts-hint' }, t('detail.web.scripts.hint')),
            h('div', { className: 'dshw-trust-row dshw-trust-network' },
              h('span', { className: `dshw-trust-badge ${trust.network === 'active' ? 'ok' : ''}` }, t('detail.web.network')),
              trust.network === 'active'
                ? h('button', { type: 'button', className: 'dshw-btn dshw-small', onClick: () => onRequestTrust(item.id, 'network', false) }, t('trust.revokeNetwork'))
                : grantButton('network', t('trust.confirm.grant'), trust.scripts !== 'active', 'dshw-web-network-hint')),
            h('div', { className: 'dshw-hint', id: 'dshw-web-network-hint' }, t('detail.web.network.hint')),
            trust.scripts !== 'active' ? h('div', { className: 'dshw-hint' }, t('trust.confirm.scripts.web')) : null) : null,
          h('div', { className: 'dshw-subhead' }, t('detail.veil')),
          h(Field, { label: t('detail.veilMode') },
            h('select', { className: 'dshw-select', value: customVeil ? 'custom' : 'inherit', 'aria-label': t('detail.veilMode'), onChange: event => {
              if (event.target.value === 'custom') save({ veilMode: 'custom', autoVeil: inheritedVeil.autoVeil, dim: inheritedVeil.dim })
              else save({ veilMode: 'inherit' })
            } },
            h('option', { value: 'inherit' }, t('detail.veil.inherit')), h('option', { value: 'custom' }, t('detail.veil.custom'))),
            customVeil ? null : h('button', { type: 'button', className: 'dshw-btn dshw-small', onClick: () => save({ veilMode: 'custom', autoVeil: inheritedVeil.autoVeil, dim: inheritedVeil.dim }) }, t('detail.veil.custom'))),
          customVeil ? h(React.Fragment, null,
            h('div', { className: 'dshw-hint' }, t('detail.veil.customHint')),
            h(Field, { label: t('setting.autoVeil'), hint: t('setting.autoVeil.hint') }, h(Switch, { checked: Boolean(options.autoVeil), label: t('setting.autoVeil'), onChange: value => save({ autoVeil: value }) })),
            h('label', { className: 'dshw-slider-field' }, h('span', null, `${t('setting.dim')} ${Math.round((veilValues.dim || 0) * 100)}%`), h('input', { type: 'range', min: 0, max: 0.9, step: 0.05, value: veilValues.dim || 0, 'aria-label': t('setting.dim'), 'aria-valuetext': `${Math.round((veilValues.dim || 0) * 100)}%`, onChange: event => saveLive({ dim: Number(event.target.value) }) })),
            h('div', { className: 'dshw-hint' }, t('setting.dim.hint')),
            h('button', { type: 'button', className: 'dshw-btn dshw-small', onClick: () => save({ veilMode: 'inherit' }) }, t('detail.veil.reset'))
          ) : h('div', { className: 'dshw-hint' }, `${t('detail.veil.inherit')} · ${t('setting.autoVeil')}: ${t(veilValues.autoVeil ? 'state.on' : 'state.off')} · ${Math.round(veilValues.dim * 100)}%`),
          h('div', { className: 'dshw-subhead' }, t('color.label')),
          h('div', { className: 'dshw-field' },
            h('input', { type: 'color', className: 'dshw-color', value: options.color ?? declaredColor ?? '#777777', 'aria-label': t('color.label'), onChange: event => save({ color: event.target.value }) }),
            h('span', { className: 'dshw-muted' }, options.color === null ? (declaredColor ? `${t('color.follow')} · ${declaredColor}` : t('color.waiting')) : `${t('color.custom')} · ${options.color}`),
            options.color !== null ? h('button', { type: 'button', className: 'dshw-btn dshw-small', onClick: () => save({ color: null }) }, t('color.reset')) : null),
          h('div', { className: 'dshw-subhead' }, t('fit.label')),
          h('div', { className: 'dshw-field' },
            h('select', { className: 'dshw-select', value: fit, 'aria-label': t('fit.label'), onChange: event => save({ fit: event.target.value }) },
              ['cover', 'contain', 'stretch', 'zoom', 'position'].map(mode => h('option', { key: mode, value: mode }, t(`fit.${mode}`)))),
            h('button', { type: 'button', className: 'dshw-btn dshw-small', onClick: () => save({ fit: 'cover', zoom: 1, positionX: 50, positionY: 50 }) }, t('fit.reset'))),
          (fit === 'zoom' || fit === 'position') ? h('label', { className: 'dshw-slider-field' }, h('span', null, `${t('fit.zoom-level')} ${Math.round(options.zoom * 100)}%`), h('input', { type: 'range', min: 1, max: 4, step: 0.05, value: options.zoom, 'aria-label': t('fit.zoom-level'), 'aria-valuetext': `${Math.round(options.zoom * 100)}%`, onChange: event => saveLive({ zoom: Number(event.target.value) }) })) : null,
          fit === 'position' ? h(React.Fragment, null,
            h('label', { className: 'dshw-slider-field' }, h('span', null, `${t('fit.positionX')} ${Math.round(options.positionX)}%`), h('input', { type: 'range', min: 0, max: 100, step: 1, value: options.positionX, 'aria-label': t('fit.positionX'), 'aria-valuetext': `${Math.round(options.positionX)}%`, onChange: event => saveLive({ positionX: Number(event.target.value) }) })),
            h('label', { className: 'dshw-slider-field' }, h('span', null, `${t('fit.positionY')} ${Math.round(options.positionY)}%`), h('input', { type: 'range', min: 0, max: 100, step: 1, value: options.positionY, 'aria-label': t('fit.positionY'), 'aria-valuetext': `${Math.round(options.positionY)}%`, onChange: event => saveLive({ positionY: Number(event.target.value) }) })),
            h('div', { className: 'dshw-hint' }, t('fit.position-hint'))) : null,
          h('div', { className: 'dshw-subhead' }, t('blur.label')),
          h('label', { className: 'dshw-slider-field' }, h('span', null, `${options.blur} px`), h('input', { type: 'range', min: 0, max: 40, step: 1, value: options.blur, 'aria-label': t('blur.label'), 'aria-valuetext': `${options.blur} px`, onChange: event => saveLive({ blur: Number(event.target.value) }) })),
          h('div', { className: 'dshw-detail-actions' },
            h('button', { type: 'button', className: 'dshw-btn dshw-small', onClick: resetLook }, t('detail.reset-look')),
            onRemove ? h('button', { type: 'button', className: 'dshw-btn dshw-small dshw-danger', onClick: () => onRemove(item.id) }, t('library.remove')) : null)))
    }

    function TrustCenter({ t, status }) {
      const grants = status.trust?.grants || []
      const revokeAll = async () => {
        for (const grant of grants) await setWallpaperTrust(grant.id, 'scripts', false)
      }
      const grantRows = grants.map(grant => {
        const meta = [typeLabel(t, grant.type)]
        if (grant.current) meta.push(t('trust.current'))
        if (grant.stale) meta.push(t('trust.stale'))
        if (grant.missing) meta.push(t('trust.missing'))
        if (grant.network) meta.push(t('detail.web.network'))
        return h('div', { key: grant.id, className: 'dshw-grant-row' },
          h('div', { className: 'dshw-grant-main' },
            h('span', { className: 'dshw-grant-title', title: grant.title }, grant.title),
            h('span', { className: 'dshw-grant-meta' }, meta.join(' · '))),
          h('button', { type: 'button', className: 'dshw-btn dshw-small', onClick: () => void setWallpaperTrust(grant.id, 'scripts', false) }, t('trust.revoke')))
      })
      return h('div', { className: 'dshw-trust-center' },
        h('div', { className: 'dshw-subhead' }, t('trust.title')),
        h('div', { className: 'dshw-hint' }, t('trust.summary', { count: grants.length })),
        grants.length === 0 ? h('div', { className: 'dshw-hint dshw-trust-empty' }, t('trust.empty')) : h('div', { className: 'dshw-grants' }, grantRows),
        grants.length > 0 ? h('button', { type: 'button', className: 'dshw-btn dshw-small dshw-danger', onClick: () => void revokeAll() }, t('trust.revokeAll')) : null,
        h('div', { className: 'dshw-hint' }, t('trust.listHint')))
    }

    function SettingsModal({ t, status, onClose }) {
      const settings = status.settings
      const rotation = settings.rotation
      const transparency = transparencyFor(settings)
      const modalRef = useRef(null)
      useModalFocus(modalRef, true)
      const [steamPath, setSteamPath] = useState(settings.steamPath)
      const initial = splitInterval(rotation.intervalSeconds)
      const [amount, setAmount] = useState(initial.amount)
      const [unit, setUnit] = useState(initial.unit)
      const [invalidInterval, setInvalidInterval] = useState(false)
      const intervalTimer = useRef(null)
      const intervalPending = useRef(null)
      useEffect(() => { setSteamPath(settings.steamPath) }, [settings.steamPath])
      useEffect(() => {
        if (intervalTimer.current || intervalPending.current) return
        const next = splitInterval(rotation.intervalSeconds); setAmount(next.amount); setUnit(next.unit); setInvalidInterval(false)
      }, [rotation.intervalSeconds])
      useEffect(() => () => {
        if (intervalTimer.current) { clearTimeout(intervalTimer.current); intervalTimer.current = null }
        intervalPending.current = null
      }, [])
      const runSave = async (patch, errorKey = 'setting.failed') => {
        try {
          await saveSettings(patch, { silent: true })
          // A saved path change triggers a fresh Host scan; refresh the grid
          // so the visible library immediately reflects the new location.
          if ('steamPath' in patch || 'extraFolders' in patch) await loadLibrary(false)
          return true
        }
        catch (error) { toast(t(errorKey, { message: localizedError(error) }), true); return false }
      }
      const chooseSteam = async () => {
        const picked = await pickFolder(t); if (!picked) return
        setSteamPath(picked)
        if (await runSave({ steamPath: picked })) toast(t('setting.saved'))
      }
      const addFolder = async () => {
        const picked = await pickFolder(t); if (!picked || settings.extraFolders.includes(picked)) return
        if (await runSave({ extraFolders: [...settings.extraFolders, picked] })) toast(t('setting.saved'))
      }
      const commitInterval = () => {
        if (intervalTimer.current) { clearTimeout(intervalTimer.current); intervalTimer.current = null }
        const pending = intervalPending.current
        intervalPending.current = null
        if (!pending) return
        const result = intervalDraft(pending.amount, pending.unit)
        if (!result.valid) { setInvalidInterval(true); return }
        setInvalidInterval(false)
        if (result.seconds === rotation.intervalSeconds) return
        void runSave({ rotation: { intervalSeconds: result.seconds } })
      }
      const intervalChanged = (nextAmount, nextUnit) => {
        setAmount(nextAmount); setUnit(nextUnit)
        intervalPending.current = { amount: nextAmount, unit: nextUnit }
        const result = intervalDraft(nextAmount, nextUnit)
        setInvalidInterval(!result.valid)
        if (intervalTimer.current) clearTimeout(intervalTimer.current)
        intervalTimer.current = null
        if (!result.valid) return
        intervalTimer.current = setTimeout(() => { intervalTimer.current = null; commitInterval() }, 350)
      }
      const unitMin = unit === 'seconds' ? 30 : 1
      const unitMax = unit === 'hours' ? 24 : unit === 'minutes' ? 1440 : 86400
      const fullTheme = settings.accentFromWallpaper === true
      return h('div', { className: 'dshw-modal-backdrop' },
        h('div', { ref: modalRef, className: 'dshw-modal dshw-root', role: 'dialog', 'aria-modal': true, 'aria-label': t('setting.title'), tabIndex: -1 },
          h('header', { className: 'dshw-modal-head' }, h('strong', null, t('setting.title')), h('button', { type: 'button', className: 'dshw-btn dshw-small', 'data-dshw-autofocus': 'true', onClick: onClose }, t('setting.close'))),
          h('div', { className: 'dshw-modal-body' },
            status.storage?.loadError || status.storage?.quarantined ? h('div', { className: 'dshw-error dshw-storage-warning' }, status.storage.loadError ? t('setting.storage.unreadable', { code: status.storage.loadError }) : t('setting.storage.quarantined', { file: status.storage.quarantined })) : null,
            status.current?.missing ? h('div', { className: 'dshw-error dshw-missing-warning' }, t('setting.currentMissing', { id: status.current.id }), h('button', { type: 'button', className: 'dshw-btn dshw-small', onClick: () => void runSave({ currentId: null, enabled: false }).then(ok => { if (ok) toast(t('setting.saved')) }) }, t('setting.clearInvalid'))) : null,
            h(Field, { label: t('setting.enabled') }, h(Switch, { checked: settings.enabled, label: t('setting.enabled'), onChange: value => void runSave({ enabled: value }) })),
            h(Field, { label: t('setting.autoVeil'), hint: t('setting.autoVeil.global') },
              h(Switch, { checked: Boolean(settings.autoVeil), label: t('setting.autoVeil'), onChange: value => void runSave({ autoVeil: value }) })),
            h('label', { className: 'dshw-slider-field' }, h('span', null, `${t('setting.dim')} ${Math.round((settings.dim || 0) * 100)}%`), h('input', { type: 'range', min: 0, max: 0.9, step: 0.05, value: settings.dim || 0, 'aria-label': t('setting.dim'), 'aria-valuetext': `${Math.round((settings.dim || 0) * 100)}%`, onChange: event => previewGlobalDim(Number(event.target.value)) })),
            h('div', { className: 'dshw-hint' }, t('setting.dim.hint')),
            h('hr', { className: 'dshw-sep' }),
            h(Field, { label: t('setting.appearancePreset'), hint: fullTheme ? t('setting.mode.fullHint') : t('setting.mode.wallpaperHint') },
              h('div', { className: 'dshw-seg', role: 'group', 'aria-label': t('setting.appearancePreset') },
                h('button', { type: 'button', className: `dshw-seg-btn${fullTheme ? '' : ' active'}`, 'aria-pressed': !fullTheme, onClick: () => void runSave({ accentFromWallpaper: false }) }, t('setting.mode.wallpaper')),
                h('button', { type: 'button', className: `dshw-seg-btn${fullTheme ? ' active' : ''}`, 'aria-pressed': fullTheme, onClick: () => void runSave({ accentFromWallpaper: true }) }, t('setting.mode.full')))),
            h('hr', { className: 'dshw-sep' }),
            h(Field, { label: t('setting.rotation.enabled'), hint: rotation.ids.length === 0 ? t('setting.rotation.empty') : null, hintId: 'dshw-rotation-enabled-hint' },
              h(Switch, { checked: rotation.enabled, label: t('setting.rotation.enabled'), disabled: rotation.ids.length === 0, describedBy: rotation.ids.length === 0 ? 'dshw-rotation-enabled-hint' : null, onChange: value => void runSave({ rotation: { enabled: value } }, 'setting.rotation-enabled-failed') })),
            h('div', { className: 'dshw-hint' }, t('setting.rotation.hint')),
            h(Field, { label: t('setting.rotation.interval') },
              h('input', { type: 'number', className: 'dshw-input dshw-number', min: unitMin, max: unitMax, value: amount, 'aria-label': t('setting.rotation.interval'), onChange: event => intervalChanged(event.target.value, unit), onBlur: commitInterval, onKeyDown: event => { if (event.key === 'Enter') event.currentTarget.blur() } }),
              h('select', { className: 'dshw-select', value: unit, 'aria-label': t('setting.rotation.interval'), onChange: event => intervalChanged(amount, event.target.value), onBlur: commitInterval },
                ['seconds', 'minutes', 'hours'].map(name => h('option', { key: name, value: name }, t(`unit.${name}`)))),
              invalidInterval ? h('div', { className: 'dshw-error' }, t('setting.interval.invalid')) : null),
            h(Field, { label: t('setting.rotation.order') },
              h('select', { className: 'dshw-select', value: rotation.order, 'aria-label': t('setting.rotation.order'), onChange: event => void runSave({ rotation: { order: event.target.value } }) },
                h('option', { value: 'random' }, t('setting.rotation.random')), h('option', { value: 'sequential' }, t('setting.rotation.sequential')))),
            h(Field, { label: t('setting.rotateOnStartup'), hint: rotation.ids.length === 0 ? t('setting.rotation.empty') : null, hintId: 'dshw-rotation-startup-hint' },
              h(Switch, { checked: settings.rotateOnStartup, label: t('setting.rotateOnStartup'), disabled: rotation.ids.length === 0, describedBy: rotation.ids.length === 0 ? 'dshw-rotation-startup-hint' : null, onChange: value => void runSave({ rotateOnStartup: value }, 'setting.rotation-enabled-failed') })),
            h('hr', { className: 'dshw-sep' }),
            h('div', { className: 'dshw-subhead' }, t('setting.transparency')),
            h('div', { className: 'dshw-hint' }, t('setting.transparency.hint')),
            REGION_KEYS.map(key => h('label', { key, className: 'dshw-slider-field' },
              h('span', null, `${t(`setting.transparency.${key}`)} ${Math.round(transparency[key] * 100)}%`),
              h('input', {
                type: 'range', min: 0, max: 1, step: 0.01, value: transparency[key], 'aria-label': t(`setting.transparency.${key}`),
                'aria-valuetext': `${Math.round(transparency[key] * 100)}%`,
                onChange: event => previewTransparency({ [key]: Number(event.target.value) }),
              }))),
            h('hr', { className: 'dshw-sep' }),
            h(TrustCenter, { t, status }),
            h('hr', { className: 'dshw-sep' }),
            h('div', { className: 'dshw-subhead' }, t('setting.paths')),
            h('div', { className: 'dshw-hint' }, t('setting.paths.summary', { count: status.library.count, sources: (status.library.sources || []).length }), status.library.weInstall ? ` · ${t('setting.paths.we', { version: status.library.weInstall.version || '' })}` : ''),
            h(Field, { label: t('setting.steam') },
              h('input', { type: 'text', className: 'dshw-input dshw-grow', spellCheck: false, value: steamPath, placeholder: t('setting.steam.placeholder'), 'aria-label': t('setting.steam'), onChange: event => setSteamPath(event.target.value), onBlur: event => { if (event.target.value !== settings.steamPath) void runSave({ steamPath: event.target.value }).then(ok => { if (ok) toast(t('setting.saved')) }) }, onKeyDown: event => { if (event.key === 'Enter') event.currentTarget.blur() } }),
              h('button', { type: 'button', className: 'dshw-btn dshw-small', onClick: () => void chooseSteam() }, t('setting.browse')),
              h('button', { type: 'button', className: 'dshw-btn dshw-small', onClick: () => { setSteamPath(''); void runSave({ steamPath: '' }) } }, t('setting.clear'))),
            h('div', { className: 'dshw-subhead' }, t('setting.extra')),
            settings.extraFolders.map(folder => h('div', { key: folder, className: 'dshw-folder-row' }, h('span', { className: 'dshw-folder-path', title: folder }, folder), h('button', { type: 'button', className: 'dshw-btn dshw-small', onClick: () => void runSave({ extraFolders: settings.extraFolders.filter(entry => entry !== folder) }) }, t('setting.remove')))),
            h('div', { className: 'dshw-field' }, h('button', { type: 'button', className: 'dshw-btn dshw-small', onClick: () => void addFolder() }, t('setting.add-folder'))))))
    }

    function clearStoredWindowGeometry() {
      try { window.localStorage?.removeItem(WINDOW_STORAGE_KEY) } catch { /* storage unavailable */ }
    }

    /** Launcher main panel: opens the floating library and returns to the conversation. */
    function WallpaperPanelLauncher() {
      const opened = useRef(false)
      useEffect(() => {
        if (opened.current) return
        opened.current = true
        setLibraryOpen(true)
        try {
          const layout = runtime.layout
          if (layout && typeof layout.selectPanel === 'function') layout.selectPanel(null)
        } catch { /* ignore */ }
      }, [])
      return null
    }

    function ConfirmRemove({ t, ids, items, busy, onCancel, onConfirm }) {
      const count = ids.length
      const title = count === 1 && items[0] ? t('library.remove.title') : t('selection.remove.title', { count })
      const confirmLabel = count === 1 && items[0] ? t('library.remove.confirm') : t('selection.remove.confirm', { count })
      const subject = count === 1 && items[0] ? items[0].title : t('selection.selected', { count })
      const modalRef = useRef(null)
      useModalFocus(modalRef, true)
      return h('div', { className: 'dshw-modal-backdrop', onMouseDown: event => { if (event.target === event.currentTarget && !busy) onCancel() } },
        h('div', { ref: modalRef, className: 'dshw-modal dshw-confirm', role: 'dialog', 'aria-modal': true, 'aria-label': title, tabIndex: -1 },
          h('header', { className: 'dshw-modal-head' }, h('strong', null, title), h('button', { type: 'button', className: 'dshw-btn dshw-small', disabled: busy, onClick: onCancel }, t('library.remove.cancel'))),
          h('div', { className: 'dshw-confirm-body' },
            h('div', { className: 'dshw-confirm-name' }, subject),
            h('p', { className: 'dshw-hint' }, t('library.remove.body')),
            h('div', { className: 'dshw-confirm-actions' },
              h('button', { type: 'button', className: 'dshw-btn', disabled: busy, onClick: onCancel }, t('library.remove.cancel')),
              h('button', { type: 'button', className: 'dshw-btn dshw-danger-solid', disabled: busy, onClick: onConfirm }, confirmLabel)))))
    }

    function TrustConfirm({ t, prompt, onCancel, onConfirm }) {
      const modalRef = useRef(null)
      useModalFocus(modalRef, true)
      const isNetwork = prompt.capability === 'network'
      const title = isNetwork ? t('detail.web.network') : (prompt.type === 'web' ? t('detail.web.scripts') : t('detail.scripts'))
      const bodyKey = isNetwork ? 'trust.confirm.network.web' : (prompt.type === 'web' ? 'trust.confirm.scripts.web' : 'trust.confirm.scripts.scene')
      return h('div', { className: 'dshw-modal-backdrop' },
        h('div', { ref: modalRef, className: 'dshw-modal dshw-confirm', role: 'dialog', 'aria-modal': true, 'aria-label': title, tabIndex: -1 },
          h('header', { className: 'dshw-modal-head' }, h('strong', null, title), h('button', { type: 'button', className: 'dshw-btn dshw-small', onClick: onCancel }, t('trust.cancel'))),
          h('div', { className: 'dshw-confirm-body' },
            h('div', { className: 'dshw-confirm-name' }, prompt.title),
            h('p', { className: 'dshw-hint' }, t(bodyKey)),
            h('div', { className: 'dshw-confirm-actions' },
              h('button', { type: 'button', className: 'dshw-btn', onClick: onCancel }, t('trust.cancel')),
              h('button', { type: 'button', className: 'dshw-btn dshw-primary', 'data-dshw-autofocus': 'true', onClick: onConfirm }, t('trust.confirm.grant'))))))
    }

    function WallpaperLibraryOverlay({ t }) {
      const overlay = useStore(overlayStore)
      const open = Boolean(overlay.open)
      const status = useStore(statusStore)
      const healthState = useStore(healthStore)
      const library = useStore(libraryStore)
      const background = useStore(bgStore)
      const [query, setQuery] = useState('')
      const [sort, setSort] = useState('name')
      const [detailId, setDetailId] = useState(null)
      const [selecting, setSelecting] = useState(false)
      const [selectedIds, setSelectedIds] = useState([])
      const [settingsOpen, setSettingsOpen] = useState(false)
      const [removeTarget, setRemoveTarget] = useState(null)
      const [removeBusy, setRemoveBusy] = useState(false)
      const [trustPrompt, setTrustPrompt] = useState(null)
      const [pageNotice, setPageNotice] = useState(null)
      const [cardCursor, setCardCursor] = useState(null)
      const [geometry, setGeometry] = useState(() => {
        const size = viewportSize()
        return defaultWindowGeometry(size.width, size.height, titlebarInset())
      })
      const searchRef = useRef(null)
      const dragRef = useRef(null)
      const resizeRef = useRef(null)
      const lastHeadDownRef = useRef({ t: 0, x: 0, y: 0 })
      const previousFocusRef = useRef(null)
      const detailRef = useRef(null)
      const detailReturnRef = useRef(null)

      const focusSettingsButton = () => { try { document.querySelector('[data-dshw-settings]')?.focus?.() } catch { /* ignore */ } }
      const focusCard = id => {
        if (id === null || id === undefined) return false
        try {
          const cards = [...document.querySelectorAll('.dshw-card')]
          const target = cards.find(card => card.getAttribute && card.getAttribute('data-dshw-card') === String(id))
          if (target && typeof target.focus === 'function') { target.focus(); return true }
        } catch { /* ignore */ }
        return false
      }
      const closeDetail = () => {
        const returnId = detailReturnRef.current
        detailReturnRef.current = null
        setDetailId(null)
        setTimeout(() => {
          const restored = returnId !== null && returnId !== undefined && focusCard(returnId)
          if (!restored) { try { searchRef.current?.focus?.() } catch { /* ignore */ } }
        }, 0)
      }
      const openDetail = id => {
        detailReturnRef.current = id
        setDetailId(id)
        setTimeout(() => { try { detailRef.current?.focus?.() } catch { /* ignore */ } }, 0)
      }
      const closeOverlay = () => {
        if (removeBusy) return
        setLibraryOpen(false)
        setRemoveTarget(null)
        setTrustPrompt(null)
        setDetailId(null)
        setSettingsOpen(false)
        setSelecting(false)
        setSelectedIds([])
      }
      const closeSettings = () => { setSettingsOpen(false); setTimeout(focusSettingsButton, 0) }

      useEffect(() => {
        if (!open) return
        previousFocusRef.current = document.activeElement
        const size = viewportSize()
        const topInset = titlebarInset()
        clearStoredWindowGeometry()
        // Always open at the default centered position and default size,
        // regardless of where the window was closed last time.
        setGeometry(defaultWindowGeometry(size.width, size.height, topInset))
        void refreshStatus()
        const current = libraryStore.get()
        if (!current.loaded || Date.now() - (current.data?.scannedAt ?? 0) > 30000) void loadLibrary(false)
        setDetailId(null)
        setSelecting(false)
        setSelectedIds([])
        setSettingsOpen(false)
        setRemoveTarget(null)
        setTrustPrompt(null)
        setPageNotice(null)
        const timer = setTimeout(() => { try { searchRef.current?.focus?.() } catch { /* ignore */ } }, 40)
        const onViewportResize = () => {
          const next = viewportSize()
          setGeometry(previous => clampWindowGeometry(previous, next.width, next.height, titlebarInset()))
        }
        window.addEventListener('resize', onViewportResize)
        return () => {
          clearTimeout(timer)
          window.removeEventListener('resize', onViewportResize)
          setTimeout(() => {
            try {
              const target = previousFocusRef.current
              if (target && typeof target.focus === 'function' && (!document.contains || document.contains(target))) target.focus()
            } catch { /* ignore */ }
          }, 0)
        }
      }, [open])

      useEffect(() => {
        if (!open) return
        const onKey = event => {
          if (event.key !== 'Escape') return
          // A higher layer (DSH Settings / Modal) owns Escape and Tab while it
          // is on top. Only handle Escape when we are the foreground layer.
          const layer = document.querySelector('.dshw-layer')
          if (layer && !layer.contains(document.activeElement)) {
            let higherDialog = null
            try {
              higherDialog = [...document.querySelectorAll('[role="dialog"][aria-modal="true"]')]
                .find(node => !layer.contains(node) && node.getClientRects().length > 0)
            } catch { higherDialog = null }
            if (higherDialog) return
          }
          event.preventDefault()
          event.stopPropagation()
          if (typeof event.stopImmediatePropagation === 'function') event.stopImmediatePropagation()
          if (trustPrompt) { setTrustPrompt(null); return }
          if (removeTarget) { if (!removeBusy) setRemoveTarget(null); return }
          if (settingsOpen) { setSettingsOpen(false); setTimeout(focusSettingsButton, 0); return }
          if (selecting) { setSelecting(false); setSelectedIds([]); setPageNotice(null); return }
          if (detailId !== null) { closeDetail(); return }
          setLibraryOpen(false)
        }
        document.addEventListener('keydown', onKey, true)
        return () => document.removeEventListener('keydown', onKey, true)
      }, [open, settingsOpen, selecting, detailId, removeTarget, removeBusy, trustPrompt])

      const items = library.data?.items || []
      useEffect(() => {
        if (detailId !== null && items.length > 0 && !items.some(item => item.id === detailId)) closeDetail()
      }, [items, detailId])
      const settings = status?.settings
      const rotation = settings?.rotation
      const hiddenCount = Number(library.data?.hiddenCount) || 0
      const rotationSet = useMemo(() => new Set(rotation?.enabled ? rotation.ids : []), [rotation?.enabled, rotation?.ids])
      const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds])
      const visible = useMemo(() => filterLibrary(items, query, sort), [items, query, sort])
      const detail = detailId === null ? null : items.find(item => item.id === detailId) ?? null
      const activeCardId = visible.some(item => item.id === cardCursor) ? cardCursor : (visible[0]?.id ?? null)

      const beginSelection = () => {
        setSelectedIds([])
        setDetailId(null)
        setPageNotice(null)
        setSelecting(true)
      }
      const toggleSelected = id => { setPageNotice(null); setSelectedIds(previous => previous.includes(id) ? previous.filter(entry => entry !== id) : [...previous, id]) }
      const selectAllVisible = () => setSelectedIds(previous => [...new Set([...previous, ...visible.map(item => item.id)])])
      const clearVisible = () => { const hide = new Set(visible.map(item => item.id)); setSelectedIds(previous => previous.filter(id => !hide.has(id))) }
      const cancelSelection = () => { setSelecting(false); setSelectedIds([]); setPageNotice(null) }
      const saveSelectionRotation = async () => {
        if (selectedIds.length === 0) { setPageNotice(t('selection.emptyRotation')); return }
        try {
          await saveSettings({ rotation: { ids: selectedIds, enabled: true } }, { silent: true })
          setSelecting(false)
          setSelectedIds([])
          setPageNotice(null)
          toast(t('rotation.saved', { count: selectedIds.length }))
        } catch (error) { toast(localizedError(error), true) }
      }
      const rescan = async () => {
        setPageNotice(null)
        const data = await loadLibrary(true)
        if (data) {
          const warnings = libraryDiagnostics(t, data)
          if (warnings.length > 0) toast(t('library.rescan-partial', { count: data.count, message: warnings[0] }), true)
          else toast(t('library.rescan-ok', { count: data.count }))
        }
        else { const error = libraryStore.get().error; toast(t('library.rescan-failed', { message: error || t('error.unknown') }), true) }
      }
      const confirmRemove = async () => {
        if (!removeTarget || removeBusy) return
        const ids = removeTarget.ids
        setRemoveBusy(true)
        try {
          const next = await api(ROUTES.remove, { method: 'POST', body: { ids } })
          acceptStatus(next)
          const removeSet = new Set(ids)
          setRemoveTarget(null)
          setSelectedIds(previous => previous.filter(entry => !removeSet.has(entry)))
          setDetailId(current => current !== null && removeSet.has(current) ? null : current)
          if (selecting) { setSelecting(false); setPageNotice(null) }
          await loadLibrary(false)
          toast(ids.length > 1 ? t('selection.removed', { count: ids.length }) : t('library.removed'))
        } catch (error) {
          toast(t('library.remove-failed', { message: localizedError(error) }), true)
        } finally {
          setRemoveBusy(false)
        }
      }
      const requestTrust = (id, capability, allowed) => {
        const item = items.find(entry => entry.id === id)
        if (!item) return
        if (!allowed) { void setWallpaperTrust(id, capability, false); return }
        setTrustPrompt({ id, title: item.title, type: item.type, capability, expectedRev: item.trustRev || null })
      }
      const confirmTrust = async () => {
        const prompt = trustPrompt
        if (!prompt) return
        setTrustPrompt(null)
        await setWallpaperTrust(prompt.id, prompt.capability, true, prompt.expectedRev)
      }
      const isControlTarget = target => Boolean(target && typeof target.closest === 'function' && target.closest('button,input,select,a,textarea'))
      const resetGeometry = () => {
        const size = viewportSize()
        setGeometry(defaultWindowGeometry(size.width, size.height, titlebarInset()))
      }
      const onHeadPointerDown = event => {
        if (event.button !== 0 || isControlTarget(event.target)) return
        // Header pointerdown prevents text selection, which can swallow the
        // browser's dblclick event; detect the second press ourselves so
        // double-click reset stays reliable.
        const now = Date.now()
        const last = lastHeadDownRef.current
        if (now - last.t < 700 && Math.abs(event.clientX - last.x) < 10 && Math.abs(event.clientY - last.y) < 10) {
          lastHeadDownRef.current = { t: 0, x: 0, y: 0 }
          dragRef.current = null
          event.preventDefault()
          resetGeometry()
          return
        }
        lastHeadDownRef.current = { t: now, x: event.clientX, y: event.clientY }
        const size = viewportSize()
        const base = clampWindowGeometry(geometry, size.width, size.height, titlebarInset())
        dragRef.current = { pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, base, latest: base }
        try { event.currentTarget.setPointerCapture(event.pointerId) } catch { /* ignore */ }
        event.preventDefault()
      }
      const onHeadPointerMove = event => {
        const drag = dragRef.current
        if (!drag || drag.pointerId !== event.pointerId) return
        const size = viewportSize()
        const next = clampWindowGeometry({
          ...drag.base,
          x: drag.base.x + event.clientX - drag.startX,
          y: drag.base.y + event.clientY - drag.startY,
        }, size.width, size.height, titlebarInset())
        drag.latest = next
        setGeometry(next)
      }
      const onHeadPointerUp = event => {
        const drag = dragRef.current
        if (!drag || drag.pointerId !== event.pointerId) return
        dragRef.current = null
        try { event.currentTarget.releasePointerCapture?.(event.pointerId) } catch { /* ignore */ }
      }
      const onHeadDoubleClick = event => {
        if (isControlTarget(event.target)) return
        resetGeometry()
      }
      const onResizePointerDown = event => {
        if (event.button !== 0) return
        event.stopPropagation()
        const size = viewportSize()
        const base = clampWindowGeometry(geometry, size.width, size.height, titlebarInset())
        resizeRef.current = { pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, base, latest: base }
        try { event.currentTarget.setPointerCapture(event.pointerId) } catch { /* ignore */ }
        event.preventDefault()
      }
      const onResizePointerMove = event => {
        const resize = resizeRef.current
        if (!resize || resize.pointerId !== event.pointerId) return
        const size = viewportSize()
        const topInset = titlebarInset()
        const minW = Math.min(WINDOW_MIN.width, Math.max(320, size.width - WINDOW_MARGIN * 2))
        const minH = Math.min(WINDOW_MIN.height, Math.max(320, size.height - topInset - WINDOW_MARGIN * 2))
        const maxW = Math.max(minW, size.width - resize.base.x - WINDOW_MARGIN)
        const maxH = Math.max(minH, size.height - resize.base.y - 4)
        const next = {
          x: resize.base.x,
          y: resize.base.y,
          w: Math.round(Math.min(maxW, Math.max(minW, resize.base.w + event.clientX - resize.startX))),
          h: Math.round(Math.min(maxH, Math.max(minH, resize.base.h + event.clientY - resize.startY))),
        }
        resize.latest = next
        setGeometry(next)
      }
      const onResizePointerUp = event => {
        const resize = resizeRef.current
        if (!resize || resize.pointerId !== event.pointerId) return
        resizeRef.current = null
        try { event.currentTarget.releasePointerCapture?.(event.pointerId) } catch { /* ignore */ }
      }
      const resizeByKey = event => {
        const step = event.shiftKey ? 40 : 16
        let dx = 0, dy = 0
        if (event.key === 'ArrowLeft') dx = -step
        else if (event.key === 'ArrowRight') dx = step
        else if (event.key === 'ArrowUp') dy = -step
        else if (event.key === 'ArrowDown') dy = step
        else if (event.key === 'Home') { resetGeometry(); event.preventDefault(); return }
        else return
        event.preventDefault(); event.stopPropagation()
        setGeometry(previous => {
          const size = viewportSize()
          const base = clampWindowGeometry(previous, size.width, size.height, titlebarInset())
          const minW = Math.min(WINDOW_MIN.width, Math.max(320, size.width - WINDOW_MARGIN * 2))
          const minH = Math.min(WINDOW_MIN.height, Math.max(320, size.height - titlebarInset() - WINDOW_MARGIN * 2))
          const maxW = Math.max(minW, size.width - base.x - WINDOW_MARGIN)
          const maxH = Math.max(minH, size.height - base.y - 4)
          return { ...base, w: Math.round(Math.min(maxW, Math.max(minW, base.w + dx))), h: Math.round(Math.min(maxH, Math.max(minH, base.h + dy))) }
        })
      }
      const onCardKey = (event, id) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          setCardCursor(id)
          if (selecting) toggleSelected(id)
          else openDetail(id)
          return
        }
        if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return
        try {
          const cards = [...event.currentTarget.parentElement.querySelectorAll('.dshw-card')]
          const index = cards.indexOf(event.currentTarget)
          const next = nextRovingIndex(cards.length, index, event.key, gridColumnsForWidth(geometry.w))
          if (next >= 0 && next !== index) { event.preventDefault(); cards[next].focus?.() }
        } catch { /* ignore */ }
      }

      const diagnostics = libraryDiagnostics(t, library.data)
      const diagnosticBanner = diagnostics.length > 0
        ? h('div', { className: 'dshw-banner dshw-warning', role: 'status' }, diagnostics.join(' · '))
        : null
      let content
      if (!status && healthState.statusError) {
        const code = healthState.health?.storage?.loadError || null
        const key = code ? `library.storage.${code}` : ''
        const localized = key ? t(key) : ''
        const detail = code ? (localized === key ? t('library.storage.generic', { code }) : localized) : healthState.statusError
        const retry = async () => {
          healthStore.set({ statusError: null, health: healthState.health })
          try {
            const result = await api(ROUTES.storageRetry, { method: 'POST', body: {} })
            healthStore.set({ statusError: null, health: result })
          } catch (error) { healthStore.set({ statusError: errorMessage(error), health: healthState.health }) }
          await refreshStatus(true)
          if (statusStore.get()) void loadLibrary(false)
        }
        content = h('div', { className: 'dshw-empty', role: 'alert' },
          h('div', { className: 'dshw-error' }, t('library.status-error')),
          h('div', { className: 'dshw-hint' }, detail),
          h('button', { type: 'button', className: 'dshw-btn', onClick: () => void retry() },
            healthState.health?.storage?.retryable ? t('library.storage-retry') : t('library.retry')))
      } else if (!status) content = h('div', { className: 'dshw-empty' }, t('library.loading'))
      else if (!status.supported) content = h('div', { className: 'dshw-empty' }, t('library.unsupported'))
      else if (library.error && !library.data) content = h('div', { className: 'dshw-empty' }, h('div', { className: 'dshw-error' }, t('library.load-error', { message: library.error })), h('button', { type: 'button', className: 'dshw-btn', onClick: () => void loadLibrary(false) }, t('library.retry')))
      else if (!library.data && library.loading) content = h('div', { className: 'dshw-empty' }, t('library.loading'))
      else if (library.data && library.data.count === 0) {
        content = h('div', { className: 'dshw-empty' },
          h('div', null, hiddenCount > 0 ? t('library.all-hidden') : t('library.none')),
          diagnosticBanner || (hiddenCount === 0 && ((library.data.notes || []).includes('no-steam-root') || (library.data.notes || []).includes('no-workshop-dir')) ? h('div', { className: 'dshw-hint' }, t('library.paths')) : null))
      } else if (visible.length === 0) content = h('div', { className: 'dshw-empty' }, t('library.no-match'))
      else {
        content = h(React.Fragment, null, diagnosticBanner, h('div', { className: 'dshw-grid', style: { gridTemplateColumns: `repeat(${gridColumnsForWidth(geometry.w)},minmax(0,1fr))` } }, visible.map(item => {
          const isCurrent = settings?.enabled && settings.currentId === item.id
          const inRotation = rotationSet.has(item.id)
          const isSelected = selecting ? selectedSet.has(item.id) : detailId === item.id
          const cardRole = selecting ? 'checkbox' : 'button'
          const cardLabel = selecting ? t('selection.check', { title: item.title }) : item.title
          return h('div', {
            key: item.id, role: cardRole, tabIndex: item.id === activeCardId ? 0 : -1, 'aria-label': cardLabel, title: item.title, 'data-dshw-card': item.id,
            className: `dshw-card${isSelected ? ' selected' : ''}${isCurrent ? ' current' : ''}${inRotation ? ' in-rotation' : ''}`,
            'aria-checked': selecting ? selectedSet.has(item.id) : undefined,
            'aria-pressed': selecting ? undefined : isSelected,
            onFocus: () => setCardCursor(item.id),
            onClick: () => { setCardCursor(item.id); if (selecting) toggleSelected(item.id); else openDetail(item.id) },
            onKeyDown: event => onCardKey(event, item.id),
          },
          h('img', { className: 'dshw-thumb', src: previewUrl(item), alt: '', loading: 'lazy', decoding: 'async', draggable: false }),
          h('div', { className: 'dshw-card-shade', 'aria-hidden': true }),
          h('div', { className: 'dshw-card-overlay' },
            h('div', { className: 'dshw-card-title' }, item.title),
            h('div', { className: 'dshw-card-meta' }, typeLabel(t, item.type))),
          isCurrent ? h('span', { className: 'dshw-current-flag' }, t('library.applied')) : null,
          selecting
            ? h('span', { className: `dshw-check${selectedSet.has(item.id) ? ' on' : ''}`, 'aria-hidden': true }, selectedSet.has(item.id) ? h(CheckIcon) : null)
            : (inRotation ? h('span', { className: 'dshw-badge' }, t('rotation.badge')) : null))
        })))
      }

      const footer = selecting
        ? h('footer', { className: 'dshw-footer' },
          h('span', { className: 'dshw-muted dshw-footer-count' }, t('selection.selected', { count: selectedIds.length })),
          h('span', { className: 'dshw-spacer' }),
          h('button', { type: 'button', className: 'dshw-btn dshw-small', onClick: selectAllVisible }, t('selection.selectAll')),
          h('button', { type: 'button', className: 'dshw-btn dshw-small', onClick: clearVisible }, t('selection.unselectAll')),
          h('button', { type: 'button', className: 'dshw-btn dshw-small', onClick: cancelSelection }, t('selection.cancel')),
          h('button', { type: 'button', className: 'dshw-btn dshw-small dshw-danger', disabled: selectedIds.length === 0 || removeBusy || library.loading, onClick: () => { setPageNotice(null); setRemoveTarget({ ids: selectedIds.slice() }) } }, t('selection.delete')),
          h('button', { type: 'button', className: 'dshw-btn dshw-small dshw-primary', disabled: selectedIds.length === 0, onClick: () => void saveSelectionRotation() }, t('selection.rotation')))
        : h('footer', { className: 'dshw-footer' },
          h('span', { className: 'dshw-muted dshw-footer-current', title: status?.settings?.enabled && status.current?.title ? status.current.title : undefined }, status?.settings?.enabled && status.current?.title ? t('library.current', { title: status.current.title }) : t('library.no-current')),
          h('span', { className: 'dshw-spacer' }),
          h('button', { type: 'button', className: 'dshw-btn dshw-small', 'data-dshw-select': 'true', disabled: !status, onClick: beginSelection }, t('library.select')),
          h('button', { type: 'button', className: 'dshw-btn dshw-small', disabled: !status, 'data-dshw-settings': 'true', onClick: () => setSettingsOpen(true) }, t('library.settings')),
          h('button', { type: 'button', className: 'dshw-btn dshw-small', 'data-dshw-rescan': 'true', disabled: library.loading || !status, onClick: () => void rescan() }, t('library.rescan')))

      if (!open) return null
      const modalOpen = Boolean(settingsOpen || removeTarget || trustPrompt)
      const reasonText = reason => {
        if (!reason) return ''
        if (reason === 'video failed to load') return t('bg.reason.video')
        if (reason === 'image failed to load') return t('bg.reason.image')
        if (String(reason).startsWith('WebWallGL')) return t('bg.reason.mount')
        const key = `bg.reason.${reason}`
        const localized = t(key)
        return localized === key ? reason : localized
      }
      const neutralPreviewNotice = background.error === 'web-no-trust' || background.error === 'web-stale'
      return h('div', { className: 'dshw-layer dshw-root' },
        h('section', {
          className: 'dshw-window dshw-root', role: 'dialog', 'aria-modal': false, 'aria-label': t('library.title'),
          inert: modalOpen ? true : undefined,
          style: { left: `${geometry.x}px`, top: `${geometry.y}px`, width: `${geometry.w}px`, height: `${geometry.h}px` },
        },
        h('header', {
          className: 'dshw-library-head', title: t('library.window-hint'),
          onPointerDown: onHeadPointerDown, onPointerMove: onHeadPointerMove, onPointerUp: onHeadPointerUp, onPointerCancel: onHeadPointerUp, onDoubleClick: onHeadDoubleClick,
        },
        h('div', { className: 'dshw-library-heading' },
          h('span', { className: 'dshw-grip', 'aria-hidden': true }, '⋮⋮'),
          h('h2', { className: 'dshw-title' }, t('library.title')),
          h('span', { className: 'dshw-muted dshw-library-current' }, status?.settings?.enabled && status.current?.title ? t('library.current', { title: status.current.title }) : t('library.no-current'))),
        h('button', { type: 'button', className: 'dshw-btn dshw-small dshw-library-close', onClick: closeOverlay }, t('library.close'))),
        h('div', { className: 'dshw-library-toolbar' },
          h('input', { ref: searchRef, type: 'search', className: 'dshw-input dshw-library-search', placeholder: t('library.search'), value: query, 'aria-label': t('library.search'), autoFocus: true, onChange: event => setQuery(event.target.value) }),
          h('select', { className: 'dshw-select', value: sort, 'aria-label': t('library.sort'), onChange: event => setSort(event.target.value) },
            h('option', { value: 'name' }, t('library.sort.name')), h('option', { value: 'recent' }, t('library.sort.recent'))),
          h('span', { className: 'dshw-muted dshw-library-count' }, t('library.count', { count: visible.length }) + (hiddenCount > 0 ? t('library.hidden-count', { count: hiddenCount }) : ''))),
        background.error ? h('div', { className: `dshw-banner dshw-library-banner${neutralPreviewNotice ? ' dshw-info' : ' dshw-error'}`, role: 'status' }, neutralPreviewNotice ? reasonText(background.error) : (background.fallback ? t('bg.fallback', { reason: reasonText(background.error) }) : reasonText(background.error))) : null,
        background.loading ? h('div', { className: 'dshw-banner dshw-loading dshw-library-banner', role: 'status' }, `${t('bg.loading')}${background.detail ? ' ' + background.detail : ''}`) : null,
        pageNotice ? h('div', { className: 'dshw-error dshw-banner dshw-library-banner', role: 'alert' }, pageNotice) : null,
        h('div', { className: 'dshw-library-body' },
          h('div', { className: 'dshw-library-scroll' }, content),
          detail && status && !selecting ? h(DetailPanel, { t, status, item: detail, panelRef: detailRef, onClose: closeDetail, onRemove: () => setRemoveTarget({ ids: [detail.id] }), onRequestTrust: requestTrust }) : null),
        footer,
        h('button', {
          type: 'button', className: 'dshw-resize', 'aria-label': t('library.resize'), title: t('library.resize'),
          onPointerDown: onResizePointerDown, onPointerMove: onResizePointerMove, onPointerUp: onResizePointerUp, onPointerCancel: onResizePointerUp,
          onKeyDown: resizeByKey,
        }, h('span', { 'aria-hidden': true }, ''))),
        settingsOpen && status ? h(SettingsModal, { t, status, onClose: closeSettings }) : null,
        removeTarget ? h(ConfirmRemove, { t, ids: removeTarget.ids, items: items.filter(item => removeTarget.ids.includes(item.id)), busy: removeBusy, onCancel: () => { if (!removeBusy) setRemoveTarget(null) }, onConfirm: () => void confirmRemove() }) : null,
        trustPrompt ? h(TrustConfirm, { t, prompt: trustPrompt, onCancel: () => setTrustPrompt(null), onConfirm: () => void confirmTrust() }) : null,
        h(Toast))
    }

    const UI_CSS = `
      .dshw-root{--dshw-panel:var(--dsw-static-neutral-bluish-00,#fff);--dshw-field:var(--dsw-static-neutral-bluish-00,#fff);--dshw-hover:var(--dsw-static-neutral-bluish-75,#f1f3f5);color:var(--dsw-alias-label-primary);font-size:13px;line-height:1.5;box-sizing:border-box}
      body[data-ds-dark-theme] .dshw-root{--dshw-panel:var(--dsw-static-neutral-bluish-875,#232324);--dshw-field:var(--dsw-static-neutral-bluish-850,#2c2c2e);--dshw-hover:var(--dsw-static-neutral-bluish-800,#353638)}
      .dshw-root *{box-sizing:border-box}
      .dshw-title{font-size:17px;font-weight:600;line-height:1.35;margin:0;white-space:nowrap}
      .dshw-layer{position:fixed;inset:0;z-index:80;pointer-events:none!important;color:var(--dsw-alias-label-primary);font-size:13px;line-height:1.5}
      .dshw-window{position:absolute;display:flex;flex-direction:column;min-width:0;min-height:0;border:1px solid var(--dsw-alias-border-l1);border-radius:14px;background:var(--dshw-panel);color:var(--dsw-alias-label-primary);box-shadow:0 24px 72px rgba(0,0,0,.42);overflow:hidden;pointer-events:auto!important}
      .dshw-library-head{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:11px 16px 9px;flex:none;cursor:grab;user-select:none;touch-action:none;border-bottom:1px solid var(--dsw-alias-border-l1)}
      .dshw-library-head:active{cursor:grabbing}
      .dshw-library-heading{display:flex;align-items:center;gap:10px;min-width:0}
      .dshw-grip{flex:none;font-size:13px;letter-spacing:-2px;color:var(--dsw-alias-label-secondary);opacity:.7;line-height:1}
      .dshw-library-current{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
      .dshw-library-close{flex:none}
      .dshw-library-toolbar{display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:8px 16px 10px;flex:none}
      .dshw-library-search{flex:1 1 200px;max-width:420px;min-width:120px}
      .dshw-library-count{white-space:nowrap;margin-left:auto}
      .dshw-library-banner{margin:0 16px 8px;flex:none}
      .dshw-library-body{position:relative;display:flex;flex:1;min-height:0;min-width:0;border-top:1px solid var(--dsw-alias-border-l1)}
      .dshw-library-scroll{flex:1;min-width:0;min-height:0;overflow:auto;padding:12px 16px 16px}
      .dshw-grid{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:10px;grid-auto-rows:max-content;align-items:start}
      .dshw-card{position:relative;width:100%;aspect-ratio:1/1;min-width:0;border:1px solid var(--dsw-alias-border-l1);border-radius:9px;background:#111;overflow:hidden;cursor:pointer;outline:none;isolation:isolate}
      .dshw-card:hover,.dshw-card:focus-visible{border-color:var(--dsw-alias-border-l2,var(--dsw-alias-border-l1));box-shadow:0 0 0 1px var(--dsw-alias-border-l1),0 4px 14px rgba(0,0,0,.25)}
      .dshw-card.current:not(.selected){border-color:var(--dsw-alias-brand-primary,#4d6bfe)}
      .dshw-card.selected{box-shadow:0 0 0 2px var(--dsw-alias-brand-primary,#4d6bfe);border-color:transparent}
      .dshw-thumb{display:block;width:100%;height:100%;object-fit:cover;transition:transform .25s ease}
      .dshw-card:hover .dshw-thumb{transform:scale(1.035)}
      .dshw-card-shade{position:absolute;left:0;right:0;bottom:0;height:60%;background:linear-gradient(to top,rgba(0,0,0,.88) 0%,rgba(0,0,0,.55) 45%,transparent 100%);pointer-events:none}
      .dshw-card-overlay{position:absolute;left:0;right:0;bottom:0;display:flex;flex-direction:column;gap:1px;padding:20px 8px 6px;color:#fff;pointer-events:none}
      .dshw-card-title{font-size:12px;font-weight:500;line-height:1.35;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;overflow-wrap:anywhere;text-shadow:0 1px 2px rgba(0,0,0,.7)}
      .dshw-card-meta{font-size:10.5px;line-height:1.3;color:rgba(255,255,255,.75);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
      .dshw-current-flag{position:absolute;left:6px;top:6px;border-radius:4px;padding:1px 5px;font-size:10px;line-height:1.5;background:var(--dsw-alias-brand-primary,#4d6bfe);color:var(--dsw-alias-label-primary-inverted,#fff);pointer-events:none;max-width:calc(100% - 46px);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
      .dshw-badge{position:absolute;right:6px;top:6px;border-radius:4px;padding:1px 6px;font-size:10px;line-height:1.5;background:rgba(0,0,0,.68);color:#fff;pointer-events:none}
      .dshw-check{position:absolute;right:6px;top:6px;width:24px;height:24px;display:flex;align-items:center;justify-content:center;border-radius:7px;border:1px solid rgba(255,255,255,.9);background:rgba(0,0,0,.6);color:#fff;padding:0;margin:0;cursor:pointer}
      .dshw-check.on{background:var(--dsw-alias-brand-primary,#4d6bfe);border-color:transparent}
      .dshw-detail{position:absolute;top:0;right:0;bottom:0;width:min(340px,92%);z-index:30;display:flex;flex-direction:column;gap:10px;overflow:auto;padding:14px 16px 20px;border-left:1px solid var(--dsw-alias-border-l1);background:var(--dshw-panel);box-shadow:-18px 0 48px rgba(0,0,0,.38)}
      .dshw-detail:focus{outline:none}
      .dshw-detail-head{display:flex;align-items:flex-start;justify-content:space-between;gap:10px;flex:none}
      .dshw-detail-title{margin:0;font-size:15px;line-height:1.4;font-weight:600;overflow-wrap:anywhere}
      .dshw-detail-close{flex:none;min-width:28px;padding:2px 8px;font-size:16px;line-height:1.2}
      .dshw-detail-preview-wrap{width:100%;aspect-ratio:16/9;overflow:hidden;border-radius:8px;background:#0b0b0c;display:flex;align-items:center;justify-content:center;user-select:none;flex:none}
      .dshw-detail-preview{display:block;width:100%;height:100%;object-fit:cover;transform-origin:center;user-select:none;touch-action:none}
      .dshw-detail-body{display:flex;flex-direction:column;gap:8px;flex:none}
      .dshw-desc{margin:0;font-size:12px;line-height:1.55;color:var(--dsw-alias-label-secondary);white-space:pre-wrap;max-height:68px;overflow:auto}
      .dshw-detail-actions{display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-top:2px}
      .dshw-subhead{font-weight:600;font-size:12px;margin-top:4px}
      .dshw-field{display:flex;align-items:center;gap:8px;flex-wrap:wrap;min-width:0}
      .dshw-field-wrap{display:flex;flex-direction:column;gap:4px;margin:9px 0}
      .dshw-field-wrap>.dshw-field{min-height:24px}
      .dshw-label{flex:0 0 150px;font-size:12px}
      .dshw-hint{font-size:11px;line-height:1.5;color:var(--dsw-alias-label-secondary);margin:0}
      .dshw-web-issue{color:var(--dsw-alias-label-error,var(--dsw-alias-label-primary))}
      .dshw-error{color:var(--dsw-alias-label-error,var(--dsw-alias-label-primary));font-size:12px}
      .dshw-banner{padding:6px 10px;border-radius:8px;background:var(--dshw-panel);border:1px solid var(--dsw-alias-border-l1)}
      .dshw-info{color:var(--dsw-alias-label-secondary)}
      .dshw-warning{color:var(--dsw-alias-label-primary);border-color:var(--dsw-alias-border-l1)}
      .dshw-loading{color:var(--dsw-alias-label-secondary);background:var(--dshw-panel);border:1px solid var(--dsw-alias-border-l1)}
      .dshw-btn{appearance:none;border:1px solid var(--dsw-alias-border-l1);background:var(--dshw-panel);color:var(--dsw-alias-label-primary);border-radius:8px;padding:5px 11px;font:inherit;font-size:13px;line-height:1.5;cursor:pointer;white-space:nowrap}
      .dshw-btn:hover:not(:disabled){background:var(--dshw-hover)}
      .dshw-btn:focus-visible,.dshw-input:focus-visible,.dshw-select:focus-visible,.dshw-switch:focus-visible{outline:2px solid var(--dsw-alias-brand-primary,#4d6bfe);outline-offset:1px}
      .dshw-btn:disabled{opacity:.45;cursor:default}
      .dshw-primary{background:var(--dsw-alias-brand-primary,#4d6bfe);border-color:transparent;color:var(--dsw-alias-label-primary-inverted,#fff)}
      .dshw-primary:hover:not(:disabled){background:var(--dsw-alias-brand-primary,#4d6bfe);filter:brightness(1.06)}
      .dshw-btn-block{width:100%;justify-content:center}
      .dshw-small{padding:3px 8px;font-size:12px}
      .dshw-danger{color:var(--dsw-alias-label-error,#e25656);border-color:color-mix(in srgb,var(--dsw-alias-label-error,#e25656) 45%,transparent)}
      .dshw-danger-solid{background:#b93b3b;border-color:transparent;color:#fff}
      .dshw-danger-solid:hover:not(:disabled){background:#c84747}
      .dshw-danger-solid:disabled{opacity:.55}
      .dshw-input,.dshw-select{border:1px solid var(--dsw-alias-border-l1);background:var(--dshw-field);color:var(--dsw-alias-label-primary);border-radius:8px;padding:5px 9px;font:inherit;font-size:13px;line-height:1.5;min-width:0}
      .dshw-input{flex:1 1 160px}
      .dshw-grow{flex:1 1 240px}
      .dshw-number{flex:0 0 84px;width:84px}
      .dshw-color{width:40px;height:28px;padding:2px;border:1px solid var(--dsw-alias-border-l1);border-radius:6px;background:var(--dshw-field);cursor:pointer}
      .dshw-switch{appearance:none;width:36px;height:20px;border-radius:999px;border:1px solid var(--dsw-alias-border-l1);background:var(--dshw-field);padding:2px;cursor:pointer;display:inline-flex;align-items:center;flex:none}
      .dshw-switch-knob{width:14px;height:14px;border-radius:50%;background:var(--dsw-alias-label-secondary);transition:transform .12s ease}
      .dshw-switch.on{background:var(--dsw-alias-brand-primary,#4d6bfe);border-color:transparent}
      .dshw-switch.on .dshw-switch-knob{transform:translateX(16px);background:#fff}
      .dshw-switch:disabled{opacity:.4;cursor:default}
      .dshw-slider-field{display:flex;flex-direction:column;gap:4px;font-size:12px;color:var(--dsw-alias-label-secondary);margin:8px 0}
      .dshw-slider-field input[type=range]{width:100%;accent-color:var(--dsw-alias-brand-primary,#4d6bfe)}
      .dshw-empty{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;text-align:center;padding:56px 18px;color:var(--dsw-alias-label-secondary);font-size:13px;min-height:280px}
      .dshw-footer{display:flex;align-items:center;gap:6px;flex-wrap:nowrap;min-width:0;flex:none;padding:9px 16px 11px;border-top:1px solid var(--dsw-alias-border-l1)}
      .dshw-footer>.dshw-btn{flex:none}
      .dshw-footer-current{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
      .dshw-footer-count{flex:none}
      .dshw-spacer{flex:1}
      .dshw-muted{color:var(--dsw-alias-label-secondary);font-size:12px}
      .dshw-resize{position:absolute;right:0;bottom:0;width:22px;height:22px;z-index:40;cursor:nwse-resize;touch-action:none;opacity:.7;padding:0;border:0;color:inherit;background:linear-gradient(135deg,transparent 52%,var(--dsw-alias-label-secondary) 52%,var(--dsw-alias-label-secondary) 61%,transparent 61%,transparent 72%,var(--dsw-alias-label-secondary) 72%,var(--dsw-alias-label-secondary) 81%,transparent 81%,transparent 90%,var(--dsw-alias-label-secondary) 90%,var(--dsw-alias-label-secondary) 97%,transparent 97%);border-bottom-right-radius:14px}
      .dshw-toast{position:absolute;left:50%;bottom:30px;transform:translateX(-50%);z-index:200;max-width:min(560px,86vw);border:1px solid var(--dsw-alias-border-l1);border-radius:10px;background:var(--dshw-panel);color:var(--dsw-alias-label-primary);padding:8px 14px;box-shadow:0 8px 28px rgba(0,0,0,.28);font-size:13px;pointer-events:none}
      .dshw-toast.error{color:var(--dsw-alias-label-error,var(--dsw-alias-label-primary))}
      .dshw-modal-backdrop{position:absolute;inset:0;z-index:90;background:rgba(0,0,0,.5);display:flex;align-items:center;justify-content:center;padding:20px;pointer-events:auto!important}
      .dshw-modal{display:flex;flex-direction:column;width:min(680px,96vw);max-height:min(780px,calc(100vh - 48px));border:1px solid var(--dsw-alias-border-l1);border-radius:14px;background:var(--dshw-panel);color:var(--dsw-alias-label-primary);box-shadow:0 24px 64px rgba(0,0,0,.4);overflow:hidden}
      .dshw-modal-head{display:flex;align-items:center;justify-content:space-between;padding:13px 18px;border-bottom:1px solid var(--dsw-alias-border-l1);font-size:15px;flex:none}
      .dshw-modal-body{overflow-y:auto;overflow-x:hidden;overscroll-behavior:contain;scrollbar-gutter:stable;background:var(--dshw-panel);will-change:scroll-position;transform:translateZ(0);contain:paint;overflow-anchor:none;padding:8px 20px 20px;min-height:0}
      .dshw-sep{border:0;border-top:1px solid var(--dsw-alias-border-l1);margin:14px 0}
      .dshw-folder-row{display:flex;align-items:center;gap:8px;margin:6px 0}
      .dshw-folder-path{flex:1;min-width:0;font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:var(--dsw-alias-label-secondary)}
      .dshw-confirm{width:min(440px,94vw)}
      .dshw-confirm-body{display:flex;flex-direction:column;gap:10px;padding:16px 20px 18px}
      .dshw-confirm-name{font-size:14px;font-weight:600;line-height:1.45;overflow-wrap:anywhere}
      .dshw-confirm-actions{display:flex;justify-content:flex-end;gap:8px;margin-top:4px}
      .dshw-resize:focus-visible{outline:2px solid var(--dsw-alias-brand-primary,#4d6bfe);outline-offset:-3px}
      .dshw-seg{display:inline-flex;gap:4px;padding:3px;border:1px solid var(--dsw-alias-border-l1);border-radius:10px;background:var(--dshw-field)}
      .dshw-seg-btn{appearance:none;border:0;border-radius:7px;padding:4px 12px;background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:12px;cursor:pointer;white-space:nowrap}
      .dshw-seg-btn.active{background:var(--dsw-alias-brand-primary,#4d6bfe);color:var(--dsw-alias-label-primary-inverted,#fff)}
      .dshw-seg-btn:focus-visible{outline:2px solid var(--dsw-alias-brand-primary,#4d6bfe);outline-offset:1px}
      .dshw-modal:focus{outline:none}
      .dshw-trust-block{margin-top:10px;padding:9px 11px;border:1px solid var(--dsw-alias-border-l1);border-radius:10px;background:var(--dshw-field)}
      .dshw-trust-row{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin:4px 0}
      .dshw-trust-row.dshw-trust-network{margin-top:10px;padding-top:8px;border-top:1px solid var(--dsw-alias-border-l1)}
      .dshw-trust-badge{display:inline-block;font-size:11.5px;line-height:1.5;padding:2px 8px;border-radius:999px;background:rgba(128,128,128,.16);color:var(--dsw-alias-label-secondary);overflow-wrap:anywhere}
      .dshw-trust-badge.ok{background:rgba(46,160,67,.16);color:var(--dsw-alias-label-primary)}
      .dshw-trust-badge.warn{background:rgba(210,153,34,.2);color:var(--dsw-alias-label-primary)}
      .dshw-trust-center .dshw-hint{margin:5px 0}
      .dshw-grants{display:flex;flex-direction:column;gap:6px;margin:8px 0}
      .dshw-grant-row{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:6px 9px;border:1px solid var(--dsw-alias-border-l1);border-radius:8px;background:var(--dshw-field)}
      .dshw-grant-main{display:flex;flex-direction:column;min-width:0;gap:1px}
      .dshw-grant-title{font-size:12.5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:400px}
      .dshw-grant-meta{font-size:11px;color:var(--dsw-alias-label-secondary);overflow-wrap:anywhere}
      .dshw-storage-warning,.dshw-missing-warning{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:8px 0;padding:8px 10px;border:1px solid var(--dsw-alias-border-l1);border-radius:8px}
      @media (prefers-reduced-motion:reduce){.dshw-thumb{transition:none}.dshw-card:hover .dshw-thumb{transform:none}}
      /* The live background reaches under the native title bar so a transparent top bar reveals it. */
      #dshw-bg-layer{position:fixed;inset:0;z-index:-1;overflow:hidden;pointer-events:none;background:#111;isolation:isolate}
      #dshw-bg-layer .dshw-bg-veil{position:absolute;inset:0;pointer-events:none}
      #dshw-bg-layer .dshw-bg-stage{position:absolute;inset:0;transform-origin:center center}
      #dshw-bg-layer .dshw-bg-stage>.dshw-bg-media{position:absolute;inset:0;width:100%;height:100%;display:block;object-fit:cover;object-position:center;margin:0;padding:0;border:0}
      #dshw-bg-layer .dshw-bg-stage>canvas{position:absolute;inset:0;width:100%!important;height:100%!important;display:block}
    `

    function testSurface() {
      return Object.freeze({
        dictionaries: Object.freeze({ en, zh }), solveVeilAlpha, veilAlpha, transformFor, filterLibrary, splitInterval, toSeconds,
        hexToWeColor, adjustAccent, fitAccentColor, hoverAccent, accentTokensFor, contrastRatio, relativeLuminance, DEFAULT_OPTIONS,
        extractAccentFromPixels, surfaceColor, scopedSurfaceTokens, fitFillColor, modalMaskFor, veilSettingsFor, trustFor, buildModeKey,
        regionFills, transparencyFor, regionCssText, tokenOverridesFor, defaultWindowGeometry, clampWindowGeometry, gridColumnsForWidth,
        markRegions, markReadableSurfaces, markDialogMasks, applyReadableFallback, clearRegionMarkers, clearReadableSurfaces,
        mergePendingSettings, intervalDraft, nextRovingIndex, libraryDiagnostics, localizedError, errorMessage,
        draft: {
          previewTransparency, previewGlobalDim, queueWallpaperOptions,
          flushTransparencyDraft, flushGlobalDraft, flushOptionDrafts,
          status: () => statusStore.get(),
        },
        constants: Object.freeze({ ROUTES, POLL_MS, PANEL_ID, DEFAULT_TRANSPARENCY, REGION_KEYS, REGION_COLORS, SURFACE_TOKENS }),
      })
    }
    const plugin = {
      inject: ['slots', 'locale', 'theme', 'layout'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, { en, zh }), 'dsh-wallpaper: dictionaries')
        const t = ctx.locale.bind(NS)
        runtime.t = t
        ctx.effect(() => {
          const tag = document.createElement('style')
          tag.setAttribute('data-dsh-wallpaper', 'ui')
          tag.textContent = UI_CSS
          document.head.append(tag)
          return () => tag.remove()
        }, 'dsh-wallpaper: ui stylesheet')
        ctx.effect(() => startController(ctx), 'dsh-wallpaper: controller')
        ctx.slots.inject('main', () => ctx.slots.register({
          name: 'main', key: PANEL_ID, locale: NS,
        }, WallpaperPanelLauncher))
        ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
          name: 'sidebar.panellist', id: PANEL_ID, order: 90,
          label: () => t('section.title'), locale: NS,
        }, WallpaperIcon))
        ctx.slots.inject('shell.overlay', () => ctx.slots.register({
          name: 'shell.overlay', id: 'dsh-wallpaper.library', order: 60,
          locale: NS, inject: () => ({ t }),
        }, WallpaperLibraryOverlay))
      },
    }
    if (globalThis.__DSH_WALLPAPER_TEST__) globalThis.__DSH_WALLPAPER_TEST__.surface = testSurface()
    return plugin
  },
})
