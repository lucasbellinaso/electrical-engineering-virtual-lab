# Public keys of EEVL Desktop releases

The public half of each key that signs official releases, as `<key id>.pem` (Ed25519, SPKI PEM). The release workflow
(`.github/workflows/desktop-release.yml`) refuses to sign unless the secret of its protected environment is the private
half of `desktop/keys/<EEVL_RELEASE_KEY_ID>.pem`. The same file, with the same name, is what the IT staff copies to the
trust folder of each computer (`%ProgramData%\EEVL\trust` or `/etc/eevl/trust`). Private keys never go in the repository.
See docs/EEVL-DESKTOP-D6-RELEASE.md.
