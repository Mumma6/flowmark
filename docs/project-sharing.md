# Project sharing

A fixed owner can invite diagnostic viewers through Settings → Project access.
Viewers read full project diagnostics, including properties, errors, results and
downloads. They cannot manage keys, membership or project settings. Access is
project-wide; reference filters do not create customer-specific permissions.

Invitations require the intended verified email and fresh session/password checks.
Removal denies later reads and removes affected delegated project grant bindings;
rejoining does not revive revoked bindings. Browser sessions, project keys and
agent grants keep their separate lifecycles. Sharing a URL grants no authority.

Owner and viewer are the only roles. The business-reader role, publication and
shared/saved evidence products are [removed](decisions/0022-retire-unused-evidence-products.md), including their tables and invitations. No legacy access is retained.

Existing account/project exports and erasure retain their own authorization and
bounded cleanup. Downloaded evidence cannot be recalled. Ownership transfer is
not implemented; destructive operations requiring sole ownership remain blocked
while a project has colleagues.
