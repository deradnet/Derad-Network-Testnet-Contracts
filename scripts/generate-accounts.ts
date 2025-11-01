import { ethers } from "hardhat";
import * as fs from "fs";

async function main() {
  console.log("=== Generating 20 Test Accounts ===\n");

  const accounts: { address: string; privateKey: string }[] = [];

  for (let i = 0; i < 20; i++) {
    const wallet = ethers.Wallet.createRandom();
    accounts.push({
      address: wallet.address,
      privateKey: wallet.privateKey
    });
    console.log(`Account ${i + 1}: ${wallet.address}`);
  }

  // Save to .test-accounts file
  const accountsContent = accounts
    .map((acc, i) => `acc-${i + 1}=${acc.privateKey.slice(2)}`)
    .join('\n');

  fs.writeFileSync('.test-accounts', accountsContent + '\n');

  // Also save as JSON for easy parsing
  fs.writeFileSync('.test-accounts.json', JSON.stringify(accounts, null, 2));

  console.log("\n✅ Generated 20 accounts");
  console.log("📄 Saved to .test-accounts and .test-accounts.json");
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
