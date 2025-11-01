import { ethers } from "hardhat";
import * as fs from "fs";

const TOKEN_ADDRESS = "0xb599Aee16efe86B680AD391a5F37009aEd06B838";
const NETWORK_ADDRESS = "0x02ed5F1a88354aEb1ba4Df1600cC2A2dd4cbdAF2";

interface TxRecord {
  step: string;
  txHash: string;
  from: string;
  gasUsed: string;
  blockNumber: number;
}

async function main() {
  console.log("=== Testing with 15 Nodes ===\n");

  const txRecords: TxRecord[] = [];
  const provider = ethers.provider;

  // Load 15 funded accounts
  const accountsData = JSON.parse(fs.readFileSync('.test-accounts.json', 'utf-8'));
  const accounts: { address: string; privateKey: string }[] = accountsData.slice(0, 15);

  const wallets = accounts.map(acc => new ethers.Wallet(acc.privateKey, provider));

  console.log(`Testing with ${wallets.length} nodes\n`);

  const token = await ethers.getContractAt("DeradTestnetToken", TOKEN_ADDRESS);
  const network = await ethers.getContractAt("DeradTestnetNetwork", NETWORK_ADDRESS);

  console.log("--- Initial Balances (first 5) ---");
  for (let i = 0; i < Math.min(5, wallets.length); i++) {
    const wallet = wallets[i];
    const sstBalance = await provider.getBalance(wallet.address);
    const tokenBalance = await token.balanceOf(wallet.address);
    console.log(`Node ${i + 1}: ${ethers.formatEther(tokenBalance)} ttDERAD, ${ethers.formatEther(sstBalance)} SST`);
  }
  console.log(`... and ${wallets.length - 5} more\n`);

  console.log("--- Step 1: Approving tokens ---");
  const stakeAmount = ethers.parseEther("10000");

  for (let i = 0; i < wallets.length; i++) {
    const wallet = wallets[i];
    const tokenWithSigner = token.connect(wallet);

    process.stdout.write(`\r[${i + 1}/${wallets.length}] Approving...`);

    const approveTx = await tokenWithSigner.approve(NETWORK_ADDRESS, stakeAmount);
    const approveReceipt = await approveTx.wait();

    if (approveReceipt) {
      txRecords.push({
        step: `Approve Node ${i + 1}`,
        txHash: approveTx.hash,
        from: wallet.address,
        gasUsed: approveReceipt.gasUsed.toString(),
        blockNumber: approveReceipt.blockNumber
      });
    }
  }
  console.log("\n✓ Approvals completed");

  console.log("\n--- Step 2: Registering nodes ---");
  let newRegistrations = 0;
  for (let i = 0; i < wallets.length; i++) {
    const wallet = wallets[i];
    const nodeInfo = await network.nodes(wallet.address);

    if (!nodeInfo.isRegistered) {
      const networkWithSigner = network.connect(wallet);
      process.stdout.write(`\r[${i + 1}/${wallets.length}] Registering...`);

      const registerTx = await networkWithSigner.registerNode();
      const registerReceipt = await registerTx.wait();

      if (registerReceipt) {
        txRecords.push({
          step: `Register Node ${i + 1}`,
          txHash: registerTx.hash,
          from: wallet.address,
          gasUsed: registerReceipt.gasUsed.toString(),
          blockNumber: registerReceipt.blockNumber
        });
        newRegistrations++;
      }
    }
  }
  console.log(`\n✓ Registrations completed (${newRegistrations} new)`);

  console.log("\n--- Step 3: Pinging nodes ---");
  for (let i = 0; i < wallets.length; i++) {
    const wallet = wallets[i];
    const networkWithSigner = network.connect(wallet);

    process.stdout.write(`\r[${i + 1}/${wallets.length}] Pinging...`);

    const pingTx = await networkWithSigner.ping();
    const pingReceipt = await pingTx.wait();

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
  console.log("\n✓ Pings completed");

  console.log("\n--- Step 4: Network status ---");
  const totalNodes = await network.totalRegisteredNodes();
  console.log(`Total registered nodes: ${totalNodes}`);
  console.log(`Nodes in this test: ${wallets.length}`);

  console.log("\n--- Step 5: Submitting packet with ${wallets.length} signatures ---");

  const packetData = `test-packet-${Date.now()}-${Math.random()}`;
  const packetHash = ethers.keccak256(ethers.toUtf8Bytes(packetData));
  const timestamp = Math.floor(Date.now() / 1000);

  console.log(`Signers: ${wallets.length}`);

  const messageHash = ethers.solidityPackedKeccak256(
    ["bytes32", "uint256"],
    [packetHash, timestamp]
  );

  console.log("Collecting signatures...");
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

  const pusher = wallets[0];
  const networkWithPusher = network.connect(pusher);

  console.log("Submitting packet...");
  const submitTx = await networkWithPusher.submitPacket(
    packetHash,
    timestamp,
    signatures,
    signers
  );

  console.log(`TX: ${submitTx.hash}`);
  const receipt = await submitTx.wait();
  console.log(`✓ Submitted! Gas: ${receipt?.gasUsed.toString()}`);
  console.log(`Explorer: https://shannon-explorer.somnia.network/tx/${submitTx.hash}`);

  if (receipt) {
    txRecords.push({
      step: `Submit Packet (${wallets.length} signers)`,
      txHash: submitTx.hash,
      from: pusher.address,
      gasUsed: receipt.gasUsed.toString(),
      blockNumber: receipt.blockNumber
    });
  }

  console.log("\n--- Step 6: Checking rewards ---");
  let totalRewards = BigInt(0);
  for (let i = 0; i < wallets.length; i++) {
    const wallet = wallets[i];
    const nodeInfo = await network.nodes(wallet.address);
    totalRewards += nodeInfo.pendingRewards;
  }

  const pusherRewards = (await network.nodes(pusher.address)).pendingRewards;
  const signerReward = (totalRewards - pusherRewards + pusherRewards / BigInt(wallets.length)) / BigInt(wallets.length);

  console.log(`Total rewards distributed: ${ethers.formatEther(totalRewards)} ttDERAD`);
  console.log(`Pusher reward: ${ethers.formatEther(pusherRewards)} ttDERAD`);
  console.log(`Expected per signer: ~${ethers.formatEther(signerReward)} ttDERAD`);

  console.log("\n--- Step 7: Claiming rewards ---");
  for (let i = 0; i < wallets.length; i++) {
    const wallet = wallets[i];
    const networkWithSigner = network.connect(wallet);
    const nodeInfo = await network.nodes(wallet.address);

    if (nodeInfo.pendingRewards > 0n) {
      process.stdout.write(`\r[${i + 1}/${wallets.length}] Claiming...`);

      const claimTx = await networkWithSigner.claimRewards();
      const claimReceipt = await claimTx.wait();

      if (claimReceipt) {
        txRecords.push({
          step: `Claim Node ${i + 1}`,
          txHash: claimTx.hash,
          from: wallet.address,
          gasUsed: claimReceipt.gasUsed.toString(),
          blockNumber: claimReceipt.blockNumber
        });
      }
    }
  }
  console.log("\n✓ Claims completed");

  console.log("\n✅ Test completed!");

  console.log("\n=== Summary ===");
  console.log(`Nodes tested: ${wallets.length}`);
  console.log(`Total transactions: ${txRecords.length}`);

  let totalGas = BigInt(0);
  let submitGas = BigInt(0);
  txRecords.forEach((tx) => {
    totalGas += BigInt(tx.gasUsed);
    if (tx.step.includes("Submit Packet")) {
      submitGas = BigInt(tx.gasUsed);
    }
  });

  console.log(`Total Gas Used: ${totalGas.toString()}`);
  console.log(`Submit Packet Gas: ${submitGas.toString()}`);
  console.log(`Average Gas/TX: ${(totalGas / BigInt(txRecords.length)).toString()}`);

  const fileTimestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const reportPath = `./test-results-${wallets.length}-nodes-${fileTimestamp}.json`;

  fs.writeFileSync(reportPath, JSON.stringify({
    testDate: new Date().toISOString(),
    tokenAddress: TOKEN_ADDRESS,
    networkAddress: NETWORK_ADDRESS,
    nodesCount: wallets.length,
    totalTransactions: txRecords.length,
    totalGasUsed: totalGas.toString(),
    submitPacketGas: submitGas.toString(),
    averageGasPerTx: (totalGas / BigInt(txRecords.length)).toString(),
    transactions: txRecords
  }, null, 2));

  console.log(`\n📄 Full report: ${reportPath}`);
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
