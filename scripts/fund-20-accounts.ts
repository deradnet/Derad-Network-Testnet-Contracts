import { ethers } from "hardhat";
import * as fs from "fs";

const TOKEN_ADDRESS = "0xb599Aee16efe86B680AD391a5F37009aEd06B838";

async function main() {
  const [deployer] = await ethers.getSigners();
  console.log("=== Funding 20 Test Accounts ===");
  console.log("Funding from:", deployer.address);

  // Read accounts
  const accountsData = JSON.parse(fs.readFileSync('.test-accounts.json', 'utf-8'));
  const accounts: { address: string; privateKey: string }[] = accountsData;

  console.log(`\nAccounts to fund: ${accounts.length}\n`);

  const token = await ethers.getContractAt("DeradTestnetToken", TOKEN_ADDRESS);
  const deployerBalance = await token.balanceOf(deployer.address);
  const deployerSST = await ethers.provider.getBalance(deployer.address);

  console.log("Deployer balances:");
  console.log(`  ttDERAD: ${ethers.formatEther(deployerBalance)}`);
  console.log(`  SST: ${ethers.formatEther(deployerSST)}\n`);

  const ttDERADPerAccount = ethers.parseEther("10000");
  const sstPerAccount = ethers.parseEther("0.04");

  // Only fund first 15 accounts
  const accountsToFund = accounts.slice(0, 15);

  const totalttDERAD = ttDERADPerAccount * BigInt(accountsToFund.length);
  const totalSST = sstPerAccount * BigInt(accountsToFund.length);

  console.log("Total required:");
  console.log(`  ttDERAD: ${ethers.formatEther(totalttDERAD)}`);
  console.log(`  SST: ${ethers.formatEther(totalSST)}\n`);

  if (deployerBalance < totalttDERAD) {
    console.error("❌ Insufficient ttDERAD balance");
    process.exit(1);
  }

  if (deployerSST < totalSST) {
    console.error("❌ Insufficient SST balance");
    process.exit(1);
  }

  console.log("Starting transfers...\n");

  const txHashes: string[] = [];

  for (let i = 0; i < accountsToFund.length; i++) {
    const account = accountsToFund[i];
    console.log(`[${i + 1}/15] Funding ${account.address}...`);

    // Transfer ttDERAD
    const tokenTx = await token.transfer(account.address, ttDERADPerAccount);
    await tokenTx.wait();
    console.log(`  ttDERAD TX: ${tokenTx.hash}`);
    txHashes.push(tokenTx.hash);

    // Transfer SST
    const sstTx = await deployer.sendTransaction({
      to: account.address,
      value: sstPerAccount
    });
    await sstTx.wait();
    console.log(`  SST TX: ${sstTx.hash}`);
    txHashes.push(sstTx.hash);

    // Verify balances
    const ttDERADBalance = await token.balanceOf(account.address);
    const sstBalance = await ethers.provider.getBalance(account.address);
    console.log(`  Balances: ${ethers.formatEther(ttDERADBalance)} ttDERAD, ${ethers.formatEther(sstBalance)} SST\n`);
  }

  console.log("=== Funding Complete ===");
  console.log(`Total transactions: ${txHashes.length}`);
  console.log(`Transferred: ${ethers.formatEther(totalttDERAD)} ttDERAD`);
  console.log(`Transferred: ${ethers.formatEther(totalSST)} SST`);

  const newDeployerBalance = await token.balanceOf(deployer.address);
  const newDeployerSST = await ethers.provider.getBalance(deployer.address);
  console.log("\nDeployer remaining:");
  console.log(`  ttDERAD: ${ethers.formatEther(newDeployerBalance)}`);
  console.log(`  SST: ${ethers.formatEther(newDeployerSST)}`);

  console.log("\n✅ All accounts funded successfully!");
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
