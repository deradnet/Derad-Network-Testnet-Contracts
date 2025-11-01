import { ethers } from "hardhat";

const TOKEN_ADDRESS = "0xb599Aee16efe86B680AD391a5F37009aEd06B838";
const NETWORK_ADDRESS = "0x02ed5F1a88354aEb1ba4Df1600cC2A2dd4cbdAF2";

// Load test accounts from .test-accounts.json file
// Generate using: npm run generate:accounts
import * as fs from "fs";
const accountsData = JSON.parse(fs.readFileSync('.test-accounts.json', 'utf-8'));
const TEST_ACCOUNTS = accountsData.slice(0, 3).map((acc: any) => acc.privateKey.replace('0x', ''));

interface TxRecord {
  step: string;
  txHash: string;
  from: string;
  gasUsed: string;
  blockNumber: number;
}

async function main() {
  console.log("=== Testing Derad Network Contracts ===\n");

  const txRecords: TxRecord[] = [];
  const provider = ethers.provider;
  const wallets = TEST_ACCOUNTS.map((pk: string) => new ethers.Wallet(pk, provider));

  const token = await ethers.getContractAt("DeradTestnetToken", TOKEN_ADDRESS);
  const network = await ethers.getContractAt("DeradTestnetNetwork", NETWORK_ADDRESS);

  for (let i = 0; i < wallets.length; i++) {
    const wallet = wallets[i];
    const balance = await provider.getBalance(wallet.address);
    const tokenBalance = await token.balanceOf(wallet.address);
    console.log(`Account ${i + 1}: ${wallet.address}`);
    console.log(`  SST Balance: ${ethers.formatEther(balance)}`);
    console.log(`  ttDERAD Balance: ${ethers.formatEther(tokenBalance)}`);
  }

  console.log("\n--- Step 1: Approving tokens for staking ---");
  const stakeAmount = ethers.parseEther("10000");

  for (let i = 0; i < wallets.length; i++) {
    const wallet = wallets[i];
    const tokenWithSigner = token.connect(wallet);
    console.log(`Approving ${ethers.formatEther(stakeAmount)} ttDERAD for account ${i + 1}...`);
    const approveTx = await tokenWithSigner.approve(NETWORK_ADDRESS, stakeAmount);
    const approveReceipt = await approveTx.wait();
    console.log(`  Approved for account ${i + 1} - TX: ${approveTx.hash}`);
    if (approveReceipt) {
      txRecords.push({
        step: `Approve tokens for Node ${i + 1}`,
        txHash: approveTx.hash,
        from: wallet.address,
        gasUsed: approveReceipt.gasUsed.toString(),
        blockNumber: approveReceipt.blockNumber
      });
    }
  }

  console.log("\n--- Step 2: Registering nodes ---");
  for (let i = 0; i < wallets.length; i++) {
    const wallet = wallets[i];
    const nodeInfo = await network.nodes(wallet.address);

    if (!nodeInfo.isRegistered) {
      const networkWithSigner = network.connect(wallet);
      console.log(`Registering node ${i + 1}...`);
      const registerTx = await networkWithSigner.registerNode();
      const registerReceipt = await registerTx.wait();
      console.log(`  Node ${i + 1} registered - TX: ${registerTx.hash}`);
      if (registerReceipt) {
        txRecords.push({
          step: `Register Node ${i + 1}`,
          txHash: registerTx.hash,
          from: wallet.address,
          gasUsed: registerReceipt.gasUsed.toString(),
          blockNumber: registerReceipt.blockNumber
        });
      }
    } else {
      console.log(`Node ${i + 1} already registered, skipping...`);
    }
  }

  console.log("\n--- Step 3: Pinging to become online ---");
  for (let i = 0; i < wallets.length; i++) {
    const wallet = wallets[i];
    const networkWithSigner = network.connect(wallet);
    console.log(`Pinging node ${i + 1}...`);
    const pingTx = await networkWithSigner.ping();
    const pingReceipt = await pingTx.wait();
    console.log(`  Node ${i + 1} is now online - TX: ${pingTx.hash}`);
    if (pingReceipt) {
      txRecords.push({
        step: `Ping Node ${i + 1}`,
        txHash: pingTx.hash,
        from: wallet.address,
        gasUsed: pingReceipt.gasUsed.toString(),
        blockNumber: pingReceipt.blockNumber
      });
    }
  }

  console.log("\n--- Step 4: Checking node status ---");
  const totalNodes = await network.totalRegisteredNodes();
  console.log(`Total registered nodes: ${totalNodes}`);

  for (let i = 0; i < wallets.length; i++) {
    const wallet = wallets[i];
    const nodeInfo = await network.nodes(wallet.address);
    console.log(`\nNode ${i + 1} (${wallet.address}):`);
    console.log(`  Registered: ${nodeInfo.isRegistered}`);
    console.log(`  Online: ${nodeInfo.isOnline}`);
    console.log(`  Staked: ${ethers.formatEther(nodeInfo.stakedAmount)} ttDERAD`);
    console.log(`  Last Ping: ${new Date(Number(nodeInfo.lastPingTime) * 1000).toISOString()}`);
  }

  console.log("\n--- Step 5: Submitting a packet with signatures ---");

  const packetData = `test-packet-${Date.now()}-${Math.random()}`;
  const packetHash = ethers.keccak256(ethers.toUtf8Bytes(packetData));
  const timestamp = Math.floor(Date.now() / 1000);

  console.log(`Packet Hash: ${packetHash}`);
  console.log(`Timestamp: ${timestamp}`);

  const messageHash = ethers.solidityPackedKeccak256(
    ["bytes32", "uint256"],
    [packetHash, timestamp]
  );

  console.log(`Message Hash: ${messageHash}`);

  const signaturesData: { address: string; signature: string }[] = [];

  for (let i = 0; i < wallets.length; i++) {
    const wallet = wallets[i];
    const signature = await wallet.signMessage(ethers.getBytes(messageHash));
    signaturesData.push({ address: wallet.address, signature });
  }

  signaturesData.sort((a, b) =>
    BigInt(a.address.toLowerCase()) < BigInt(b.address.toLowerCase()) ? -1 : 1
  );

  const signatures = signaturesData.map(s => s.signature);
  const signers = signaturesData.map(s => s.address);

  console.log("\nSorted signers:");
  signers.forEach((signer, i) => console.log(`  ${i + 1}. ${signer}`));

  const pusher = wallets[0];
  const networkWithPusher = network.connect(pusher);

  console.log(`\nSubmitting packet from pusher: ${pusher.address}`);
  const submitTx = await networkWithPusher.submitPacket(
    packetHash,
    timestamp,
    signatures,
    signers
  );

  console.log(`Transaction hash: ${submitTx.hash}`);
  console.log("Waiting for confirmation...");
  const receipt = await submitTx.wait();
  console.log(`Packet submitted! Gas used: ${receipt?.gasUsed.toString()}`);
  if (receipt) {
    txRecords.push({
      step: "Submit Packet",
      txHash: submitTx.hash,
      from: pusher.address,
      gasUsed: receipt.gasUsed.toString(),
      blockNumber: receipt.blockNumber
    });
  }

  console.log("\n--- Step 6: Checking rewards ---");
  for (let i = 0; i < wallets.length; i++) {
    const wallet = wallets[i];
    const nodeInfo = await network.nodes(wallet.address);
    console.log(`Node ${i + 1} pending rewards: ${ethers.formatEther(nodeInfo.pendingRewards)} ttDERAD`);
  }

  console.log("\n--- Step 7: Claiming rewards ---");
  for (let i = 0; i < wallets.length; i++) {
    const wallet = wallets[i];
    const networkWithSigner = network.connect(wallet);
    const nodeInfo = await network.nodes(wallet.address);

    if (nodeInfo.pendingRewards > 0n) {
      console.log(`Claiming ${ethers.formatEther(nodeInfo.pendingRewards)} ttDERAD for node ${i + 1}...`);
      const claimTx = await networkWithSigner.claimRewards();
      const claimReceipt = await claimTx.wait();
      console.log(`  Claimed - TX: ${claimTx.hash}`);

      if (claimReceipt) {
        txRecords.push({
          step: `Claim rewards Node ${i + 1}`,
          txHash: claimTx.hash,
          from: wallet.address,
          gasUsed: claimReceipt.gasUsed.toString(),
          blockNumber: claimReceipt.blockNumber
        });
      }

      const newBalance = await token.balanceOf(wallet.address);
      console.log(`  New balance: ${ethers.formatEther(newBalance)} ttDERAD`);
    }
  }

  console.log("\n--- Final Balances ---");
  for (let i = 0; i < wallets.length; i++) {
    const wallet = wallets[i];
    const tokenBalance = await token.balanceOf(wallet.address);
    const nodeInfo = await network.nodes(wallet.address);
    console.log(`Node ${i + 1}: ${ethers.formatEther(tokenBalance)} ttDERAD (Pending: ${ethers.formatEther(nodeInfo.pendingRewards)})`);
  }

  console.log("\n✅ Testing completed successfully!");

  console.log("\n=== Transaction Summary ===");
  console.log(`Total transactions: ${txRecords.length}\n`);

  let totalGas = BigInt(0);
  txRecords.forEach((tx, idx) => {
    console.log(`${idx + 1}. ${tx.step}`);
    console.log(`   TX Hash: ${tx.txHash}`);
    console.log(`   From: ${tx.from}`);
    console.log(`   Gas Used: ${tx.gasUsed}`);
    console.log(`   Block: ${tx.blockNumber}`);
    console.log(`   Explorer: https://shannon-explorer.somnia.network/tx/${tx.txHash}\n`);
    totalGas += BigInt(tx.gasUsed);
  });

  console.log(`Total Gas Used: ${totalGas.toString()}`);

  // Save to file
  const fs = require('fs');
  const fileTimestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const reportPath = `./test-results-${fileTimestamp}.json`;

  fs.writeFileSync(reportPath, JSON.stringify({
    testDate: new Date().toISOString(),
    tokenAddress: TOKEN_ADDRESS,
    networkAddress: NETWORK_ADDRESS,
    totalTransactions: txRecords.length,
    totalGasUsed: totalGas.toString(),
    transactions: txRecords
  }, null, 2));

  console.log(`\n📄 Full report saved to: ${reportPath}`);
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
