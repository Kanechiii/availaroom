# Accessibility and cross-device regression

Keep the existing application design and role workflows. This change focuses
on concrete keyboard failures, not a visual redesign or accessibility
certification.

- Dashboard skip link is first in tab order; activation moves focus to main.
- Profile options use a disclosure with ordinary buttons, not an ARIA menu
  claiming unsupported menu keyboard semantics.
- Edit profile and account settings use native modal dialogs; background
  controls are inert while open, initial focus is on close, Escape closes the
  dialog, and focus returns to the persistent account trigger.
- The photo upload remains a real file input with a keyboard focus indicator.
- Navigation and disclosure Escape paths restore focus to their trigger.

The existing isolated ChromeDriver audit now exercises native keyboard
navigation and both account dialogs at 1440 and 320 CSS pixels, alongside
existing six-size responsive, role and reduced-motion checks. No real
account, hosted credentials or production data is needed. The test attempts
a background focus change to verify native modal isolation. Record actual
CI results; do not infer success merely from this document.

Remaining: complete independent manual review of all pages, screen readers
(NVDA/VoiceOver), high contrast, zoom/reflow, error announcement, map and
touch accessibility, real devices, Firefox and Safari. These checks require
an appropriate browser/device environment; no WCAG conformance claim is made.
