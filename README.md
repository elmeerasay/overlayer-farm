# Overlayer Testnet Farming Bot

Auto-farm daily onchain tasks on [testnet.overlayer.fi/early-user](https://testnet.overlayer.fi/early-user) (Ethereum Sepolia).

## Features

- Mint C+ (wrap USDC) & T+ (wrap USDT)
- Stake C+ → sC+ & T+ → sT+
- Send C+/T+ between wallets
- Bridge C+ via LayerZero OFT (Sepolia → Base Sepolia)
- Auto-hit daily transaction target (43 txs)
- OG NFT mint
- Multi-wallet support (unlimited)
- Auto-fund sub-wallets from wallet #1
- Auto-skip faucet if balance sufficient

## Requirements

- Node.js v18+
- Sepolia ETH for gas (~0.05 ETH per wallet per run)
- ethers v5 + dotenv

## Install

```bash
npm install ethers@5 dotenv
```

## Setup

```bash
cp sample.env .env
```

Edit `.env` — add your RPC and private keys:

```env
RPC=https://rpc.ankr.com/eth_sepolia/YOUR_KEY
API=https://api.overlayer.fi

PK1=0xaaa...
PK2=0xbbb...
PK3=0xccc...
```

Add as many `PK{n}` as you want. Wallet #1 auto-funds the rest.

## Run

```bash
node run-all.js
```

## Daily Tasks (rotating amounts)

| Task | Description | Points |
|------|-------------|--------|
| Mint | Wrap USDC → C+ | ~321 |
| Stake | Deposit C+ → sC+ | ~282 |
| Bridge | OFT bridge to Base Sepolia | ~385 |
| Send | Transfer C+ to another wallet | ~338 |
| Receive | Receive T+ from another wallet | ~460 |
| Transactions | Hit 43 daily txs | ~945 |

## Notes

- Uses Aave testnet faucet for free USDC/USDT (has per-address cap)
- Bridge uses LayerZero (Sepolia EID 40161 → Base Sepolia EID 40245)
- OG NFT requires social handles linked first via the website
- Run daily for max points accumulation
