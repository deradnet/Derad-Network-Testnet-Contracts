import { ethers } from "hardhat";
import * as fs from "fs";

const TOKEN_ADDRESS = "0xb599Aee16efe86B680AD391a5F37009aEd06B838";
const NETWORK_ADDRESS = "0x02ed5F1a88354aEb1ba4Df1600cC2A2dd4cbdAF2";

// Load test accounts from .test-accounts.json file
const testAccountsData = JSON.parse(fs.readFileSync('.test-accounts.json', 'utf-8'));
const TEST_ACCOUNTS = testAccountsData.slice(0, 3).map((acc: any) => acc.privateKey.replace('0x', ''));

async function main() {
  console.log("=== Checking All Staked Amounts ===\n");

  const provider = ethers.provider;
  const network = await ethers.getContractAt("DeradTestnetNetwork", NETWORK_ADDRESS);
  const token = await ethers.getContractAt("DeradTestnetToken", TOKEN_ADDRESS);

  // Get total registered nodes
  const totalNodes = await network.totalRegisteredNodes();
  console.log(`Total registered nodes: ${totalNodes}\n`);

  // Check known test accounts
  const testWallets = TEST_ACCOUNTS.map((pk: string) => new ethers.Wallet(pk, provider));

  console.log("=== Known Test Accounts ===");
  let totalStaked = BigInt(0);
  const registeredNodes: { address: string; stake: bigint; online: boolean; rewards: bigint }[] = [];

  for (let i = 0; i < testWallets.length; i++) {
    const wallet = testWallets[i];
    const nodeInfo = await network.nodes(wallet.address);

    if (nodeInfo.isRegistered) {
      console.log(`\nNode ${i + 1}: ${wallet.address}`);
      console.log(`  Registered: ${nodeInfo.isRegistered}`);
      console.log(`  Online: ${nodeInfo.isOnline}`);
      console.log(`  Staked: ${ethers.formatEther(nodeInfo.stakedAmount)} ttDERAD`);
      console.log(`  Pending Rewards: ${ethers.formatEther(nodeInfo.pendingRewards)} ttDERAD`);
      console.log(`  Last Ping: ${new Date(Number(nodeInfo.lastPingTime) * 1000).toISOString()}`);

      if (nodeInfo.unregisterTime > 0) {
        console.log(`  Unregister Time: ${new Date(Number(nodeInfo.unregisterTime) * 1000).toISOString()}`);
      }

      totalStaked += nodeInfo.stakedAmount;
      registeredNodes.push({
        address: wallet.address,
        stake: nodeInfo.stakedAmount,
        online: nodeInfo.isOnline,
        rewards: nodeInfo.pendingRewards
      });
    } else {
      console.log(`\nNode ${i + 1}: ${wallet.address} - NOT REGISTERED`);
    }
  }

  // Check newly generated accounts
  try {
    const fs = require('fs');
    if (fs.existsSync('.test-accounts.json')) {
      const newAccountsData = JSON.parse(fs.readFileSync('.test-accounts.json', 'utf-8'));
      const newAccounts: { address: string; privateKey: string }[] = newAccountsData;

      console.log("\n\n=== Generated Test Accounts ===");
      for (let i = 0; i < newAccounts.length; i++) {
        const account = newAccounts[i];
        const nodeInfo = await network.nodes(account.address);

        if (nodeInfo.isRegistered) {
          console.log(`\nNode ${testWallets.length + i + 1}: ${account.address}`);
          console.log(`  Registered: ${nodeInfo.isRegistered}`);
          console.log(`  Online: ${nodeInfo.isOnline}`);
          console.log(`  Staked: ${ethers.formatEther(nodeInfo.stakedAmount)} ttDERAD`);
          console.log(`  Pending Rewards: ${ethers.formatEther(nodeInfo.pendingRewards)} ttDERAD`);

          totalStaked += nodeInfo.stakedAmount;
          registeredNodes.push({
            address: account.address,
            stake: nodeInfo.stakedAmount,
            online: nodeInfo.isOnline,
            rewards: nodeInfo.pendingRewards
          });
        }
      }
    }
  } catch (error) {
    // No generated accounts file
  }

  // Summary
  console.log("\n\n=== Summary ===");
  console.log(`Total registered nodes found: ${registeredNodes.length}`);
  console.log(`Total nodes in contract: ${totalNodes}`);
  console.log(`Total staked: ${ethers.formatEther(totalStaked)} ttDERAD`);

  const onlineCount = registeredNodes.filter(n => n.online).length;
  console.log(`Online nodes: ${onlineCount}/${registeredNodes.length}`);

  const totalPendingRewards = registeredNodes.reduce((sum, n) => sum + n.rewards, BigInt(0));
  console.log(`Total pending rewards: ${ethers.formatEther(totalPendingRewards)} ttDERAD`);

  // Contract balances
  const networkBalance = await token.balanceOf(NETWORK_ADDRESS);
  console.log(`\nNetwork contract balance: ${ethers.formatEther(networkBalance)} ttDERAD`);

  // Check minimum stake
  const minimumStake = await network.minimumStake();
  console.log(`Minimum stake required: ${ethers.formatEther(minimumStake)} ttDERAD`);

  // List all nodes
  if (registeredNodes.length > 0) {
    console.log("\n\n=== All Registered Nodes ===");
    registeredNodes.forEach((node, idx) => {
      console.log(`${idx + 1}. ${node.address.slice(0, 10)}... - ${ethers.formatEther(node.stake)} ttDERAD ${node.online ? '🟢' : '🔴'}`);
    });
  }
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
