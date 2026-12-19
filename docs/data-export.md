# Data export

This guide lists the places where Sorokit UI lets a user download data, and what
each download contains. Related to #1259.

## Account and transaction data

| Where | Format | Contents | Filename |
| --- | --- | --- | --- |
| Account screen, **Export** button | JSON | Address, account details, balances, export timestamp | `sorokit-account-<first 8 chars of address>.json` |
| Transactions screen, **Export CSV** | CSV | Transaction history, filtered by the chosen start and end dates | `transactions-<date>.csv` |
| Transactions screen, **Export JSON** | JSON | Same records as the CSV export | `transactions-<date>.json` |
| Transactions screen, **Tax report** | CSV | FIFO capital gain/loss rows, using unit prices entered by the user | `tax-report-<from>-to-<to>.csv` |

The transaction history CSV has these columns:

```
Hash,Ledger,CreatedAt,Status,Fee (stroops),Operations,Memo
```

The tax report CSV has these columns:

```
Date,Type,Asset,Amount,Price,Proceeds,Cost Basis,Gain/Loss,Transaction Hash,Note
```

## Other downloads

| Component or screen | Format | Contents |
| --- | --- | --- |
| `TransactionHistoryTable` | CSV | Transaction rows. Accepts an `onExport(csv)` callback that replaces the download |
| `RewardHistory` | CSV | Staking rewards with estimated USD values. Accepts `onExport(csv)` |
| `BatchPaymentProcessor` | CSV or JSON | Per-recipient results of a batch payment |
| `ContractEventFeed` | JSON | Contract events currently held by the feed |
| Settings screen | CSV | Audit log (`sorokit-audit-log.csv`) |

## Current limitation: no combined export

There is no single action that exports transactions and balances together.
Balances are included only in the Account screen's JSON export, and transaction
history is exported separately from the Transactions screen. A user who needs
both has to run the two exports and combine the files themselves.
