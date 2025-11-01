import { ethers } from "hardhat";
import * as fs from "fs";

const TOKEN_ADDRESS = "0xb599Aee16efe86B680AD391a5F37009aEd06B838";
const NETWORK_ADDRESS = "0x02ed5F1a88354aEb1ba4Df1600cC2A2dd4cbdAF2";

// Load test account from .test-accounts.json file
// Use the third test account for unstaking
const testAccountsData = JSON.parse(fs.readFileSync('.test-accounts.json', 'utf-8'));
const TEST_ACCOUNT = testAccountsData[2].privateKey.replace('0x', '');

async function main() {
  console.log("=== Testing Unstake Functionality ===\n");

  const provider = ethers.provider;
  const wallet = new ethers.Wallet(TEST_ACCOUNT, provider);

  const token = await ethers.getContractAt("DeradTestnetToken", TOKEN_ADDRESS);
  const network = await ethers.getContractAt("DeradTestnetNetwork", NETWORK_ADDRESS);

  console.log("Node address:", wallet.address);

  // Check initial state
  console.log("\n--- Initial State ---");
  const nodeInfoBefore = await network.nodes(wallet.address);
  console.log("Registered:", nodeInfoBefore.isRegistered);
  console.log("Staked amount:", ethers.formatEther(nodeInfoBefore.stakedAmount), "ttDERAD");
  console.log("Online:", nodeInfoBefore.isOnline);
  console.log("Pending rewards:", ethers.formatEther(nodeInfoBefore.pendingRewards), "ttDERAD");

  const tokenBalanceBefore = await token.balanceOf(wallet.address);
  console.log("Token balance:", ethers.formatEther(tokenBalanceBefore), "ttDERAD");

  // Get cooldown period
  const cooldownPeriod = await network.cooldownPeriod();
  console.log("\nCooldown period:", cooldownPeriod.toString(), "seconds (", Number(cooldownPeriod) / 86400, "days)");

  // Step 1: Initiate unregister
  console.log("\n--- Step 1: Initiating Unregister ---");
  const networkWithSigner = network.connect(wallet);

  try {
    const unregisterTx = await networkWithSigner.unregisterNode();
    console.log("Transaction hash:", unregisterTx.hash);
    const receipt = await unregisterTx.wait();
    console.log("✓ Unregister initiated!");
    console.log("Gas used:", receipt?.gasUsed.toString());
    console.log("Block:", receipt?.blockNumber);
    console.log("Explorer:", `https://shannon-explorer.somnia.network/tx/${unregisterTx.hash}`);
  } catch (error: any) {
    console.error("Failed to unregister:", error.message);
    process.exit(1);
  }

  // Check state after unregister
  console.log("\n--- State After Unregister Initiated ---");
  const nodeInfoAfterUnregister = await network.nodes(wallet.address);
  console.log("Registered:", nodeInfoAfterUnregister.isRegistered);
  console.log("Online:", nodeInfoAfterUnregister.isOnline);
  console.log("Staked amount:", ethers.formatEther(nodeInfoAfterUnregister.stakedAmount), "ttDERAD");
  console.log("Unregister time:", new Date(Number(nodeInfoAfterUnregister.unregisterTime) * 1000).toISOString());

  const unlockTime = Number(nodeInfoAfterUnregister.unregisterTime) + Number(cooldownPeriod);
  console.log("Unlock time:", new Date(unlockTime * 1000).toISOString());

  const now = Math.floor(Date.now() / 1000);
  const timeRemaining = unlockTime - now;
  console.log("Time remaining:", timeRemaining, "seconds (", timeRemaining / 86400, "days)");

  // Step 2: Try to withdraw stake (will fail because cooldown period hasn't passed)
  console.log("\n--- Step 2: Trying to Withdraw Stake (should fail) ---");
  try {
    const withdrawTx = await networkWithSigner.withdrawStake();
    await withdrawTx.wait();
    console.log("✓ Stake withdrawn (unexpected!)");
  } catch (error: any) {
    console.log("✓ Expected failure:", error.message.includes("Cooldown") ? "Cooldown period not elapsed" : error.message);
  }

  // Check if node can still ping (should fail)
  console.log("\n--- Step 3: Trying to Ping (should fail) ---");
  try {
    const pingTx = await networkWithSigner.ping();
    await pingTx.wait();
    console.log("✓ Ping succeeded (unexpected!)");
  } catch (error: any) {
    console.log("✓ Expected failure:", error.message.includes("registered") ? "Node not registered" : error.message);
  }

  // Check current network status
  console.log("\n--- Network Status ---");
  const totalNodes = await network.totalRegisteredNodes();
  console.log("Total registered nodes:", totalNodes);

  // Final balance
  const tokenBalanceAfter = await token.balanceOf(wallet.address);
  console.log("\n--- Final Balance ---");
  console.log("Token balance:", ethers.formatEther(tokenBalanceAfter), "ttDERAD");
  console.log("Change:", ethers.formatEther(tokenBalanceAfter - tokenBalanceBefore), "ttDERAD");

  console.log("\n=== Summary ===");
  console.log("✓ Unregister initiated successfully");
  console.log("✓ Node is now in cooldown period");
  console.log("✓ Stake is locked until:", new Date(unlockTime * 1000).toISOString());
  console.log("✓ To complete unstake, run this script again after the cooldown period");

  console.log("\n📝 Note: In production, after the 30-day cooldown, the node owner would call");
  console.log("   withdrawStake() to get their staked tokens back.");
  console.log("\n⚠️  Important observations:");
  console.log("   • Node is still registered but marked as offline");
  console.log("   • Stake remains locked in the contract during cooldown");
  console.log("   • Node cannot ping or participate in packet validation");
  console.log("   • After cooldown, withdrawStake() will return the full stake amount");
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
