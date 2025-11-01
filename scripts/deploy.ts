import { ethers, upgrades } from "hardhat";

async function main() {
  const [deployer] = await ethers.getSigners();

  console.log("Deploying contracts with the account:", deployer.address);

  const adminAddress = "0xad2e33533ffa2f43278101225cfeadced41a0d44";
  console.log("Admin address:", adminAddress);

  // Deploy DeradTestnetToken
  console.log("\n--- Deploying DeradTestnetToken ---");
  const DeradTestnetToken = await ethers.getContractFactory("DeradTestnetToken");
  const token = await upgrades.deployProxy(
    DeradTestnetToken,
    [adminAddress],
    { initializer: "initialize", kind: "uups" }
  );
  await token.waitForDeployment();
  const tokenAddress = await token.getAddress();
  console.log("DeradTestnetToken deployed to:", tokenAddress);

  // Deploy DeradTestnetNetwork
  console.log("\n--- Deploying DeradTestnetNetwork ---");
  const DeradTestnetNetwork = await ethers.getContractFactory("DeradTestnetNetwork");
  const network = await upgrades.deployProxy(
    DeradTestnetNetwork,
    [tokenAddress, adminAddress],
    { initializer: "initialize", kind: "uups" }
  );
  await network.waitForDeployment();
  const networkAddress = await network.getAddress();
  console.log("DeradTestnetNetwork deployed to:", networkAddress);

  // Transfer 20% of tokens to the network contract (treasury)
  console.log("\n--- Transferring tokens to treasury ---");
  const totalSupply = await token.totalSupply();
  const treasuryAmount = totalSupply * BigInt(20) / BigInt(100);

  console.log("Total supply:", ethers.formatEther(totalSupply), "ttDERAD");
  console.log("Treasury amount (20%):", ethers.formatEther(treasuryAmount), "ttDERAD");

  const transferTx = await token.transfer(networkAddress, treasuryAmount);
  await transferTx.wait();
  console.log("Transferred", ethers.formatEther(treasuryAmount), "ttDERAD to network contract");

  // Verify balances
  const networkBalance = await token.balanceOf(networkAddress);
  const deployerBalance = await token.balanceOf(deployer.address);
  console.log("\n--- Final Balances ---");
  console.log("Network contract balance:", ethers.formatEther(networkBalance), "ttDERAD");
  console.log("Deployer balance:", ethers.formatEther(deployerBalance), "ttDERAD");

  // Display contract info
  console.log("\n--- Deployment Summary ---");
  console.log("Token Address:", tokenAddress);
  console.log("Network Address:", networkAddress);
  console.log("Admin Address:", adminAddress);
  console.log("\n--- Configuration ---");
  const minimumStake = await network.minimumStake();
  const pingInterval = await network.pingInterval();
  const rewardPerPacket = await network.rewardPerPacket();
  const pusherRewardPercentage = await network.pusherRewardPercentage();
  const cooldownPeriod = await network.cooldownPeriod();

  console.log("Minimum Stake:", ethers.formatEther(minimumStake), "ttDERAD");
  console.log("Ping Interval:", pingInterval.toString(), "seconds (", Number(pingInterval) / 60, "minutes)");
  console.log("Reward Per Packet:", ethers.formatEther(rewardPerPacket), "ttDERAD");
  console.log("Pusher Reward Percentage:", pusherRewardPercentage.toString() + "%");
  console.log("Cooldown Period:", cooldownPeriod.toString(), "seconds (", Number(cooldownPeriod) / 86400, "days)");

  console.log("\n✅ Deployment completed successfully!");
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
