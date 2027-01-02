# Customer data retention (owner decision, 29 Dec 2026)

Source: the table from the owner's lawyer (Luxembourg, DSGVO Art. 5, Code de commerce Art. 16). Owner to confirm the lawyer approved it.

| Data | Rule | How |
|---|---|---|
| Carts without an order | 90 days (3 months) after the last change – owner chose longer than the lawyer’s 30-day recommendation (not a legal requirement) | nightly cleanup |
| Wishlist + wanted cards | 12 months without activity (change or sign-in) | nightly cleanup |
| Unconfirmed sign-ups | 30 days after sign-up | nightly cleanup (account deleted) |
| Inactive accounts | warning e-mail after 23 months without sign-in; deleted 30 days later if still no sign-in (≈ 2 years) | nightly cleanup; no e-mail service = no warning = no deletion |
| Newsletter | until unsubscribe | unsubscribe link; removed with the account |
| Backups | 30 days | `db-backup.yml` artifact retention |
| Orders and invoices | 10 years | never deleted by the cleanup; on account deletion only the link to the account is removed |
| AML/KYC | not collected | ask the lawyer whether it applies at all |

- Customers delete their own account in Account → Settings (edge function `delete-account`; types their e-mail to confirm). Deleted: login, profile, address, collection, binders, wishlist, cart, restock alerts, reviews, newsletter sign-up. Kept: orders, invoices, support tickets (unlinked).
- Admin accounts are never cleaned up and can't be deleted from the account page.
- Automatic cleanup is **off** until an admin switches it on in Admin → Customers → Data cleanup (`shop42.sql`, edge function `retention`, GitHub Action `retention.yml`). The log keeps counts only, no names or e-mails.
