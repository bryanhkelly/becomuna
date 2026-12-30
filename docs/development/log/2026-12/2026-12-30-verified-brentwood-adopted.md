# Verified Brentwood package adopted

Date: 2026-12-30. Brentwood revision `d4d7a8d48da5420a0b6738d15175df4c1d51926b`, run 52857234443.

## Meaningful changes

- The web app uses the Brentwood package that Brentwood's own checks passed on, with the page images the product owner approved. The recorded exception for an unverified package is gone.
- The package loads its rarely used parts on demand, so pages start smaller.

## Verification

- The archive's SHA-256, `e26437c2c7d97457815c7ad87077343a32db2c9b5c67d8edc364105db943286f`, is the one the Brentwood run printed. See [dependency evidence](../../../setup/brentwood-dependency.md) for how it was rebuilt.
- `promote-brentwood.mjs` confirmed the run with GitHub before copying the archive.

## Remaining work

- Brentwood's packaged catalog holds the folder it was built in. It should name packages instead.

## References

- [Brentwood dependency evidence](../../../setup/brentwood-dependency.md)
