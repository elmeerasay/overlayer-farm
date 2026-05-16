require('/opt/sandbox/env/node_modules/dotenv').config({ path: require('path').join(__dirname, '.env') });
const { ethers } = require('/opt/sandbox/env/node_modules/ethers');
const fs = require('fs');
const path = require('path');

const RPC = process.env.RPC || 'https://rpc.ankr.com/eth_sepolia';
const API = process.env.API || 'https://api.overlayer.fi';
const provider = new ethers.providers.JsonRpcProvider(RPC);

const ADDR = {
  USDC: '0x94a9D9AC8a22534E3FaCa9F4e7F2E2cf85d5E4C8',
  USDT: '0xaA8E23Fb1079EA71e0a56F48a2aA51851D8433D0',
  C_PLUS: '0xE815718D44694ec4637CB775C468d87f6e15B538',
  T_PLUS: '0xe20534a32f9162488a90026F268a74fBE28d272D',
  SC_PLUS: '0x753937137Eb92871A6F3517514d4f1Ee860e3FDF',
  ST_PLUS: '0x079a4Bf1Cbd0E4ce15391340cB46efA6396aBc82',
  AAVE_FAUCET: '0xC959483DBa39aa9E78757139af0e9a2EDEb3f42D',
};

const LZ_DST_EID = 40245;
const GAS = { gasLimit: 200000 };
const GAS_SM = { gasLimit: 80000 };

const ERC20_ABI = [
  'function approve(address,uint256) returns (bool)',
  'function balanceOf(address) view returns (uint256)',
  'function transfer(address,uint256) returns (bool)',
  'function allowance(address,address) view returns (uint256)',
];

const MINT_ABI = [
  'function mint(tuple(address benefactor, address beneficiary, address collateral, uint256 collateralAmount, uint256 overlayerWrapAmount) order)',
  'function balanceOf(address) view returns (uint256)',
  'function approve(address,uint256) returns (bool)',
  'function transfer(address,uint256) returns (bool)',
  'function allowance(address,address) view returns (uint256)',
];

const STAKE_ABI = [
  'function deposit(uint256 assets, address receiver) returns (uint256)',
  'function balanceOf(address) view returns (uint256)',
  'function approve(address,uint256) returns (bool)',
];

const FAUCET_ABI = ['function mint(address token, address to, uint256 value) returns (uint256)'];

const OFT_ABI = [
  'function quoteSend(tuple(uint32 dstEid, bytes32 to, uint256 amountLD, uint256 minAmountLD, bytes extraOptions, bytes composeMsg, bytes oftCmd) sendParam, bool payInLzToken) view returns (tuple(uint256 nativeFee, uint256 lzTokenFee))',
  'function send(tuple(uint32 dstEid, bytes32 to, uint256 amountLD, uint256 minAmountLD, bytes extraOptions, bytes composeMsg, bytes oftCmd) sendParam, tuple(uint256 nativeFee, uint256 lzTokenFee) fee, address refundAddress) payable returns (tuple(bytes32 guid, uint64 nonce, tuple(uint256 nativeFee, uint256 lzTokenFee) fee))',
  'function approvalRequired() view returns (bool)',
];

const sleep = ms => new Promise(r => setTimeout(r, ms));
const log = (tag, msg) => console.log(`[${new Date().toLocaleString('id-ID',{timeZone:'Asia/Jakarta'})}] ${tag} ${msg}`);

function loadSigners() {
  const keys = [];
  for (let i = 1; ; i++) {
    const pk = process.env[`PK${i}`];
    if (!pk) break;
    keys.push(pk.startsWith('0x') ? pk : '0x' + pk);
  }
  if (keys.length === 0) throw new Error('No wallets. Add PK1=, PK2=, ... to .env');
  const signers = keys.map(pk => new ethers.Wallet(pk, provider));
  log('LOAD', `${signers.length} wallets from .env`);
  return signers;
}

async function doApprove(signer, token, spender, amount) {
  const c = new ethers.Contract(token, ERC20_ABI, signer);
  const a = await c.allowance(signer.address, spender);
  if (a.gte(amount)) return;
  const tx = await c.approve(spender, ethers.constants.MaxUint256, { gasLimit: 60000 });
  await tx.wait();
}

async function getPoints(addr) {
  const r = await fetch(`${API}/api-s/socials/onchain-tasks/points/${addr}`);
  return (await r.json()).totalPoints || 0;
}

async function mintOG(signer) {
  const addr = signer.address;
  const ts = Math.floor(Date.now()/1000) + 300;
  const message = `Request Overlayer OG mint\n${addr.toLowerCase()}\n${ts}`;
  const signature = await signer.signMessage(message);
  const r = await fetch(`${API}/api-s/socials/og/mint/${addr}`, {
    method:'POST', headers:{'Content-Type':'application/json'},
    body: JSON.stringify({ message, signature }),
  });
  const d = await r.json();
  log('OG-NFT', `${addr.slice(0,10)} → ${JSON.stringify(d)}`);
}

async function farmComplete(signer, otherAddr, tasks) {
  const addr = signer.address;
  log('FARM', `\n═══════ ${addr} ═══════`);
  let txCount = 0;

  const faucet = new ethers.Contract(ADDR.AAVE_FAUCET, FAUCET_ABI, signer);
  const cPlus = new ethers.Contract(ADDR.C_PLUS, MINT_ABI, signer);
  const tPlus = new ethers.Contract(ADDR.T_PLUS, MINT_ABI, signer);
  const scPlus = new ethers.Contract(ADDR.SC_PLUS, STAKE_ABI, signer);
  const stPlus = new ethers.Contract(ADDR.ST_PLUS, STAKE_ABI, signer);

  // 1. Faucet (skip if enough balance)
  const usdc = new ethers.Contract(ADDR.USDC, ERC20_ABI, signer);
  const usdt = new ethers.Contract(ADDR.USDT, ERC20_ABI, signer);
  const usdcBal = await usdc.balanceOf(addr);
  const usdtBal = await usdt.balanceOf(addr);
  const needed = ethers.utils.parseUnits('2000', 6);

  if (usdcBal.lt(needed)) {
    log('1', 'Faucet USDC...');
    try {
      let tx = await faucet.mint(ADDR.USDC, addr, ethers.utils.parseUnits('10000', 6), { gasLimit: 150000 });
      await tx.wait(); txCount++;
    } catch(e) { log('1', `⚠️ USDC faucet: ${e.message?.slice(0,80)}`); }
  } else {
    log('1', `USDC OK: ${ethers.utils.formatUnits(usdcBal, 6)}`);
  }
  if (usdtBal.lt(needed)) {
    log('1', 'Faucet USDT...');
    try {
      let tx = await faucet.mint(ADDR.USDT, addr, ethers.utils.parseUnits('10000', 6), { gasLimit: 150000 });
      await tx.wait(); txCount++;
    } catch(e) { log('1', `⚠️ USDT faucet: ${e.message?.slice(0,80)}`); }
  } else {
    log('1', `USDT OK: ${ethers.utils.formatUnits(usdtBal, 6)}`);
  }
  await sleep(2000);

  // 2. Mint C+
  const mintTask = tasks.find(t => t.type==='mint' && t.product==='usdc');
  const stakeTask = tasks.find(t => t.type==='stake' && t.product==='usdc');
  const sendTask = tasks.find(t => t.type==='send' && t.product==='usdc');
  const bridgeTask = tasks.find(t => t.type==='bridge' && t.product==='usdc');

  const totalC = (mintTask?.amount||500) + (stakeTask?.amount||300) + (sendTask?.amount||200) + (bridgeTask?.amount||200) + 500;
  await doApprove(signer, ADDR.USDC, ADDR.C_PLUS, ethers.utils.parseUnits(String(totalC), 6));

  log('2', `Minting ${totalC} C+...`);
  let tx = await cPlus.mint([addr, addr, ADDR.USDC, ethers.utils.parseUnits(String(totalC), 6), ethers.utils.parseUnits(String(totalC), 18)], GAS);
  await tx.wait(); txCount++;
  log('2', `✅ ${totalC} C+ minted`);
  await sleep(2000);

  // 3. Mint T+
  const totalT = 1000;
  await doApprove(signer, ADDR.USDT, ADDR.T_PLUS, ethers.utils.parseUnits(String(totalT), 6));
  log('3', `Minting ${totalT} T+...`);
  tx = await tPlus.mint([addr, addr, ADDR.USDT, ethers.utils.parseUnits(String(totalT), 6), ethers.utils.parseUnits(String(totalT), 18)], GAS);
  await tx.wait(); txCount++;
  log('3', `✅ ${totalT} T+ minted`);
  await sleep(2000);

  // 4. Stake C+
  const stakeAmt = ethers.utils.parseUnits(String(stakeTask?.amount || 300), 18);
  await doApprove(signer, ADDR.C_PLUS, ADDR.SC_PLUS, stakeAmt);
  log('4', `Staking ${stakeTask?.amount||300} C+...`);
  tx = await scPlus.deposit(stakeAmt, addr, GAS);
  await tx.wait(); txCount++;
  log('4', '✅ C+ staked');
  await sleep(2000);

  // 5. Stake T+
  const stakeTAmt = ethers.utils.parseUnits('500', 18);
  await doApprove(signer, ADDR.T_PLUS, ADDR.ST_PLUS, stakeTAmt);
  log('5', 'Staking 500 T+...');
  tx = await stPlus.deposit(stakeTAmt, addr, GAS);
  await tx.wait(); txCount++;
  log('5', '✅ T+ staked');
  await sleep(2000);

  // 6. Send C+ to other wallet
  const sendAmt = ethers.utils.parseUnits(String(sendTask?.amount || 200), 18);
  log('6', `Sending ${sendTask?.amount||200} C+ → ${otherAddr.slice(0,10)}...`);
  tx = await cPlus.transfer(otherAddr, sendAmt, GAS_SM);
  await tx.wait(); txCount++;
  log('6', '✅ C+ sent');
  await sleep(2000);

  // 7. Bridge C+ via OFT (Sepolia → Base Sepolia)
  const bridgeAmt = ethers.utils.parseUnits(String(bridgeTask?.amount || 188), 18);
  log('7', `Bridging ${bridgeTask?.amount||188} C+ → Base Sepolia...`);
  try {
    const oft = new ethers.Contract(ADDR.C_PLUS, OFT_ABI, signer);
    let needsApproval = false;
    try { needsApproval = await oft.approvalRequired(); } catch {}
    if (needsApproval) await doApprove(signer, ADDR.C_PLUS, ADDR.C_PLUS, bridgeAmt);

    const toBytes32 = ethers.utils.hexZeroPad(addr, 32);
    const minAmount = bridgeAmt.mul(99).div(100);
    const sendParam = [LZ_DST_EID, toBytes32, bridgeAmt, minAmount, '0x', '0x', '0x'];
    const fee = await oft.quoteSend(sendParam, false);
    log('7', `  LZ fee: ${ethers.utils.formatEther(fee.nativeFee)} ETH`);

    tx = await oft.send(sendParam, [fee.nativeFee, 0], addr, { value: fee.nativeFee, gasLimit: 300000 });
    await tx.wait(); txCount++;
    log('7', `✅ Bridged | ${tx.hash}`);
  } catch(e) {
    log('7', `⚠️ Bridge failed: ${e.message?.slice(0, 100)}`);
  }
  await sleep(2000);

  // 8. Daily tx target
  const txTask = tasks.find(t => t.type === 'transaction');
  const target = txTask?.amount || 43;
  const remaining = Math.max(0, target - txCount);
  log('8', `${txCount}/${target} txs, need ${remaining} more...`);

  for (let i = 0; i < remaining; i++) {
    tx = await cPlus.mint([addr, addr, ADDR.USDC, ethers.utils.parseUnits('5', 6), ethers.utils.parseUnits('5', 18)], GAS);
    await tx.wait(); txCount++;
    if (i % 10 === 0 && i > 0) log('8', `  ${txCount}/${target}...`);
    await sleep(1200);
  }

  const pts = await getPoints(addr);
  log('FARM', `✅ Complete! ${txCount} txs | ${pts} points`);
}

async function main() {
  const signers = loadSigners();

  for (const s of signers) {
    const eth = ethers.utils.formatEther(await provider.getBalance(s.address));
    log('INIT', `${s.address} | ${eth} ETH`);
  }

  // Fund wallets from #1 if low
  if (signers.length > 1) {
    for (let i = 1; i < signers.length; i++) {
      const bal = await provider.getBalance(signers[i].address);
      if (bal.lt(ethers.utils.parseEther('0.015'))) {
        log('FUND', `Sending 0.02 ETH → wallet #${i+1}...`);
        const ftx = await signers[0].sendTransaction({ to: signers[i].address, value: ethers.utils.parseEther('0.02') });
        await ftx.wait();
        log('FUND', `✅ ${ftx.hash}`);
        await sleep(2000);
      }
    }
  }

  // Get daily tasks
  const resp = await fetch(`${API}/api-s/socials/onchain-tasks`);
  const { tasks } = await resp.json();
  log('TASKS', 'Daily tasks:');
  tasks.forEach(t => log('TASKS', `  ${t.type} ${t.amount} ${t.product||''} → ${t.points} pts`));

  // GDPR consent
  for (const s of signers) {
    await fetch(`${API}/api-s/gdpr-consent/${s.address}`, { method:'POST', headers:{'Content-Type':'application/json'}, body:'{}' });
  }

  // Farm each wallet
  for (let i = 0; i < signers.length; i++) {
    const other = signers[(i+1) % signers.length].address;
    await farmComplete(signers[i], other, tasks);
    await sleep(3000);
  }

  // OG NFT
  for (const s of signers) {
    await mintOG(s);
    await sleep(2000);
  }

  // Summary
  log('', '\n═══════ SUMMARY ═══════');
  for (const s of signers) {
    const pts = await getPoints(s.address);
    const eth = ethers.utils.formatEther(await provider.getBalance(s.address));
    log('DONE', `${s.address} → ${pts} pts | ${eth} ETH`);
  }
}

main().catch(e => console.error('Fatal:', e.message));
