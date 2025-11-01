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
  console.log("=== Testing Derad Network with Multiple Nodes ===\n");

  const txRecords: TxRecord[] = [];

  // Read test accounts
  const accountsData = JSON.parse(fs.readFileSync('.test-accounts.json', 'utf-8'));
  const accounts: { address: string; privateKey: string }[] = accountsData;

  const provider = ethers.provider;

  // Filter accounts that have funds
  const fundedAccounts: typeof accounts = [];
  for (const acc of accounts) {
    const balance = await provider.getBalance(acc.address);
    if (balance > 0n) {
      fundedAccounts.push(acc);
    }
  }

  console.log(`Total accounts generated: ${accounts.length}`);
  console.log(`Funded accounts: ${fundedAccounts.length}\n`);

  const wallets = fundedAccounts.map(acc => new ethers.Wallet(acc.privateKey, provider));

  const token = await ethers.getContractAt("DeradTestnetToken", TOKEN_ADDRESS);
  const network = await ethers.getContractAt("DeradTestnetNetwork", NETWORK_ADDRESS);

  console.log("Checking initial balances...");
  for (let i = 0; i < wallets.length; i++) {
    const wallet = wallets[i];
    const sstBalance = await provider.getBalance(wallet.address);
    const tokenBalance = await token.balanceOf(wallet.address);
    console.log(`Node ${i + 1}: ${wallet.address.slice(0, 10)}... - ${ethers.formatEther(tokenBalance)} ttDERAD, ${ethers.formatEther(sstBalance)} SST`);
  }

  console.log("\n--- Step 1: Approving tokens for staking ---");
  const stakeAmount = ethers.parseEther("10000");

  for (let i = 0; i < wallets.length; i++) {
    const wallet = wallets[i];
    const tokenWithSigner = token.connect(wallet);
    console.log(`[${i + 1}/${wallets.length}] Approving for ${wallet.address.slice(0, 10)}...`);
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
  console.log("✓ All approvals completed");

  console.log("\n--- Step 2: Registering nodes ---");
  for (let i = 0; i < wallets.length; i++) {
    const wallet = wallets[i];
    const nodeInfo = await network.nodes(wallet.address);

    if (!nodeInfo.isRegistered) {
      const networkWithSigner = network.connect(wallet);
      console.log(`[${i + 1}/${wallets.length}] Registering ${wallet.address.slice(0, 10)}...`);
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
      }
    } else {
      console.log(`[${i + 1}/${wallets.length}] Already registered, skipping...`);
    }
  }
  console.log("✓ All registrations completed");

  console.log("\n--- Step 3: Pinging nodes ---");
  for (let i = 0; i < wallets.length; i++) {
    const wallet = wallets[i];
    const networkWithSigner = network.connect(wallet);
    console.log(`[${i + 1}/${wallets.length}] Pinging ${wallet.address.slice(0, 10)}...`);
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
  console.log("✓ All pings completed");

  console.log("\n--- Step 4: Checking network status ---");
  const totalNodes = await network.totalRegisteredNodes();
  console.log(`Total registered nodes in contract: ${totalNodes}`);

  let onlineCount = 0;
  for (let i = 0; i < wallets.length; i++) {
    const wallet = wallets[i];
    const nodeInfo = await network.nodes(wallet.address);
    if (nodeInfo.isOnline) onlineCount++;
  }
  console.log(`Online nodes from test: ${onlineCount}/${wallets.length}`);

  console.log("\n--- Step 5: Submitting packet with all signatures ---");

  const packetData = `test-packet-${Date.now()}-${Math.random()}`;
  const packetHash = ethers.keccak256(ethers.toUtf8Bytes(packetData));
  const timestamp = Math.floor(Date.now() / 1000);

  console.log(`Packet Hash: ${packetHash}`);
  console.log(`Timestamp: ${timestamp}`);
  console.log(`Number of signers: ${wallets.length}`);

  const messageHash = ethers.solidityPackedKeccak256(
    ["bytes32", "uint256"],
    [packetHash, timestamp]
  );

  const signaturesData: { address: string; signature: string }[] = [];

  for (let i = 0; i < wallets.length; i++) {
    const wallet = wallets[i];
    const signature = await wallet.signMessage(ethers.getBytes(messageHash));
    signaturesData.push({ address: wallet.address, signature });
  }

  // Sort by address
  signaturesData.sort((a, b) =>
    BigInt(a.address.toLowerCase()) < BigInt(b.address.toLowerCase()) ? -1 : 1
  );

  const signatures = signaturesData.map(s => s.signature);
  const signers = signaturesData.map(s => s.address);

  console.log("Signers sorted by address");

  const pusher = wallets[0];
  const networkWithPusher = network.connect(pusher);

  console.log(`Pusher: ${pusher.address}`);
  console.log("Submitting packet...");

  const submitTx = await networkWithPusher.submitPacket(
    packetHash,
    timestamp,
    signatures,
    signers
  );

  console.log(`TX Hash: ${submitTx.hash}`);
  const receipt = await submitTx.wait();
  console.log(`✓ Packet submitted! Gas used: ${receipt?.gasUsed.toString()}`);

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
  const rewardPerPacket = ethers.parseEther("1");
  const pusherRewardPercentage = 25;
  const signerRewardPercentage = 75;

  const pusherReward = (rewardPerPacket * BigInt(pusherRewardPercentage)) / BigInt(100);
  const totalSignerReward = (rewardPerPacket * BigInt(signerRewardPercentage)) / BigInt(100);
  const rewardPerSigner = totalSignerReward / BigInt(wallets.length);

  console.log(`Expected pusher reward: ${ethers.formatEther(pusherReward)} ttDERAD`);
  console.log(`Expected per signer: ${ethers.formatEther(rewardPerSigner)} ttDERAD`);
  console.log(`Pusher is also signer, so pusher total: ${ethers.formatEther(pusherReward + rewardPerSigner)} ttDERAD\n`);

  let totalRewards = BigInt(0);
  for (let i = 0; i < wallets.length; i++) {
    const wallet = wallets[i];
    const nodeInfo = await network.nodes(wallet.address);
    console.log(`Node ${i + 1}: ${ethers.formatEther(nodeInfo.pendingRewards)} ttDERAD`);
    totalRewards += nodeInfo.pendingRewards;
  }
  console.log(`Total rewards distributed: ${ethers.formatEther(totalRewards)} ttDERAD`);

  console.log("\n--- Step 7: Claiming rewards ---");
  for (let i = 0; i < wallets.length; i++) {
    const wallet = wallets[i];
    const networkWithSigner = network.connect(wallet);
    const nodeInfo = await network.nodes(wallet.address);

    if (nodeInfo.pendingRewards > 0n) {
      console.log(`[${i + 1}/${wallets.length}] Claiming ${ethers.formatEther(nodeInfo.pendingRewards)} ttDERAD...`);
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
  console.log("✓ All rewards claimed");

  console.log("\n--- Final Balances ---");
  for (let i = 0; i < wallets.length; i++) {
    const wallet = wallets[i];
    const tokenBalance = await token.balanceOf(wallet.address);
    console.log(`Node ${i + 1}: ${ethers.formatEther(tokenBalance)} ttDERAD`);
  }

  console.log("\n✅ Testing completed successfully!");

  console.log("\n=== Transaction Summary ===");
  console.log(`Total nodes tested: ${wallets.length}`);
  console.log(`Total transactions: ${txRecords.length}\n`);

  let totalGas = BigInt(0);
  txRecords.forEach((tx) => {
    totalGas += BigInt(tx.gasUsed);
  });

  console.log(`Total Gas Used: ${totalGas.toString()}`);
  console.log(`Average Gas Per TX: ${(totalGas / BigInt(txRecords.length)).toString()}`);

  // Save to file
  const fileTimestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const reportPath = `./test-results-${wallets.length}-nodes-${fileTimestamp}.json`;

  fs.writeFileSync(reportPath, JSON.stringify({
    testDate: new Date().toISOString(),
    tokenAddress: TOKEN_ADDRESS,
    networkAddress: NETWORK_ADDRESS,
    nodesCount: wallets.length,
    totalTransactions: txRecords.length,
    totalGasUsed: totalGas.toString(),
    averageGasPerTx: (totalGas / BigInt(txRecords.length)).toString(),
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
