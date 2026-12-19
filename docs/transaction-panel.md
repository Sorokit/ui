# TransactionPanel amounts and assets

This guide describes how the single payment form in `TransactionPanel` treats the
amount and the selected asset. Related to #1253.

## Which asset the amount is in

The amount is always in the asset chosen in the **Asset** dropdown:

- Each option shows the asset and your balance of it.
- The amount field is labelled `Amount (<asset>)`.
- The hint under the field shows the balance of the selected asset.

The panel does not convert amounts. It shows no equivalent value in another asset
or in fiat, and changing the asset keeps the number you typed while changing what
it means. Check the amount again after switching assets.

## Fees and balance checks

The network fee is paid in XLM, whichever asset you send. The panel estimates it
with `client.transaction.estimateFee()`.

| Sending | The amount must not exceed |
| --- | --- |
| XLM | XLM balance minus the estimated fee |
| Any other asset | Balance of that asset |

For other assets, the form does not check that your XLM balance covers the fee.

## Amount format

The minimum amount is `0.0000001`. Up to 7 decimal places are accepted by
default, which the `decimals` prop changes.
