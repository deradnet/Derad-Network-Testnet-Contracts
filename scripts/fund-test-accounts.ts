import { ethers } from "hardhat";

const TOKEN_ADDRESS = "0xb599Aee16efe86B680AD391a5F37009aEd06B838";

const TEST_ACCOUNTS = [
  "0x6D6817B26329c9ab9Bf7B0fe6b098CAD924C7994",
  "0x9C6a5D23D4AFA5d9644fBd1ACDB788449F16E6a9",
  "0x4370E14c9F18A75eE2Cb0F761350928D0f7D79f6"
];

async function main() {
  const [deployer] = await ethers.getSigners();
  console.log("Funding test accounts from:", deployer.address);

  const token = await ethers.getContractAt("DeradTestnetToken", TOKEN_ADDRESS);
  const deployerBalance = await token.balanceOf(deployer.address);
  console.log("Deployer balance:", ethers.formatEther(deployerBalance), "ttDERAD\n");

  const amountPerAccount = ethers.parseEther("10000");

  for (let i = 0; i < TEST_ACCOUNTS.length; i++) {
    const account = TEST_ACCOUNTS[i];
    console.log(`Transferring ${ethers.formatEther(amountPerAccount)} ttDERAD to account ${i + 1} (${account})...`);

    const transferTx = await token.transfer(account, amountPerAccount);
    await transferTx.wait();

    const balance = await token.balanceOf(account);
    console.log(`  New balance: ${ethers.formatEther(balance)} ttDERAD`);
  }

  const newDeployerBalance = await token.balanceOf(deployer.address);
  console.log("\nDeployer balance after transfers:", ethers.formatEther(newDeployerBalance), "ttDERAD");
  console.log("✅ Test accounts funded successfully!");
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
