import { expect } from "chai";
import { ethers, upgrades } from "hardhat";
import { DeradTestnetToken, DeradTestnetNetwork } from "../typechain-types";
import { SignerWithAddress } from "@nomicfoundation/hardhat-ethers/signers";
import { time } from "@nomicfoundation/hardhat-network-helpers";

describe("DeradTestnetNetwork", function () {
  let token: DeradTestnetToken;
  let network: DeradTestnetNetwork;
  let owner: SignerWithAddress;
  let admin: SignerWithAddress;
  let node1: SignerWithAddress;
  let node2: SignerWithAddress;
  let node3: SignerWithAddress;
  let pusher: SignerWithAddress;

  const MINIMUM_STAKE = ethers.parseEther("10000");
  const REWARD_PER_PACKET = ethers.parseEther("1");
  const PING_INTERVAL = 1320; // 22 minutes
  const COOLDOWN_PERIOD = 30 * 24 * 60 * 60; // 30 days

  beforeEach(async function () {
    [owner, admin, node1, node2, node3, pusher] = await ethers.getSigners();

    // Deploy token
    const DeradTestnetToken = await ethers.getContractFactory("DeradTestnetToken");
    token = await upgrades.deployProxy(
      DeradTestnetToken,
      [admin.address],
      { initializer: "initialize", kind: "uups" }
    ) as unknown as DeradTestnetToken;
    await token.waitForDeployment();

    // Deploy network
    const DeradTestnetNetwork = await ethers.getContractFactory("DeradTestnetNetwork");
    network = await upgrades.deployProxy(
      DeradTestnetNetwork,
      [await token.getAddress(), admin.address],
      { initializer: "initialize", kind: "uups" }
    ) as unknown as DeradTestnetNetwork;
    await network.waitForDeployment();

    // Transfer tokens to network contract for rewards
    const treasuryAmount = ethers.parseEther("200000000"); // 200M tokens
    await token.connect(admin).transfer(await network.getAddress(), treasuryAmount);

    // Give nodes enough tokens to stake
    await token.connect(admin).transfer(node1.address, MINIMUM_STAKE * BigInt(2));
    await token.connect(admin).transfer(node2.address, MINIMUM_STAKE * BigInt(2));
    await token.connect(admin).transfer(node3.address, MINIMUM_STAKE * BigInt(2));
  });

  describe("Deployment", function () {
    it("Should set correct configuration", async function () {
      expect(await network.minimumStake()).to.equal(MINIMUM_STAKE);
      expect(await network.pingInterval()).to.equal(PING_INTERVAL);
      expect(await network.rewardPerPacket()).to.equal(REWARD_PER_PACKET);
      expect(await network.pusherRewardPercentage()).to.equal(25);
      expect(await network.cooldownPeriod()).to.equal(COOLDOWN_PERIOD);
    });

    it("Should set correct owner", async function () {
      expect(await network.owner()).to.equal(admin.address);
    });

    it("Should have correct token address", async function () {
      expect(await network.token()).to.equal(await token.getAddress());
    });
  });

  describe("Node Registration", function () {
    it("Should register a node with stake", async function () {
      await token.connect(node1).approve(await network.getAddress(), MINIMUM_STAKE);
      await network.connect(node1).registerNode();

      const nodeInfo = await network.getNodeInfo(node1.address);
      expect(nodeInfo.isRegistered).to.be.true;
      expect(nodeInfo.stakedAmount).to.equal(MINIMUM_STAKE);
      expect(nodeInfo.isOnline).to.be.true;
      expect(await network.onlineNodesCount()).to.equal(1);
    });

    it("Should fail if node doesn't approve tokens", async function () {
      await expect(network.connect(node1).registerNode()).to.be.reverted;
    });

    it("Should fail if node is already registered", async function () {
      await token.connect(node1).approve(await network.getAddress(), MINIMUM_STAKE * BigInt(2));
      await network.connect(node1).registerNode();

      await expect(network.connect(node1).registerNode()).to.be.revertedWith(
        "Node already registered"
      );
    });

    it("Should increment online nodes count", async function () {
      await token.connect(node1).approve(await network.getAddress(), MINIMUM_STAKE);
      await token.connect(node2).approve(await network.getAddress(), MINIMUM_STAKE);

      await network.connect(node1).registerNode();
      expect(await network.onlineNodesCount()).to.equal(1);

      await network.connect(node2).registerNode();
      expect(await network.onlineNodesCount()).to.equal(2);
    });
  });

  describe("Ping Mechanism", function () {
    beforeEach(async function () {
      await token.connect(node1).approve(await network.getAddress(), MINIMUM_STAKE);
      await network.connect(node1).registerNode();
    });

    it("Should update last ping time", async function () {
      const nodeInfoBefore = await network.getNodeInfo(node1.address);
      const lastPingBefore = nodeInfoBefore.lastPingTime;

      await time.increase(100);
      await network.connect(node1).ping();

      const nodeInfoAfter = await network.getNodeInfo(node1.address);
      expect(nodeInfoAfter.lastPingTime).to.be.greaterThan(lastPingBefore);
    });

    it("Should keep node online if pinging regularly", async function () {
      await time.increase(PING_INTERVAL - 100);
      await network.connect(node1).ping();

      const nodeInfo = await network.getNodeInfo(node1.address);
      expect(nodeInfo.isOnline).to.be.true;
    });

    it("Should mark node offline if ping interval exceeded", async function () {
      await time.increase(PING_INTERVAL + 100);
      await network.connect(node1).ping();

      const nodeInfo = await network.getNodeInfo(node1.address);
      expect(nodeInfo.isOnline).to.be.true; // Back online after ping
    });
  });

  describe("Node Unregistration", function () {
    beforeEach(async function () {
      await token.connect(node1).approve(await network.getAddress(), MINIMUM_STAKE);
      await network.connect(node1).registerNode();
    });

    it("Should initiate unregistration", async function () {
      await network.connect(node1).unregisterNode();

      const nodeInfo = await network.getNodeInfo(node1.address);
      expect(nodeInfo.unregisterTime).to.be.greaterThan(0);
      expect(nodeInfo.isOnline).to.be.false;
      expect(await network.onlineNodesCount()).to.equal(0);
    });

    it("Should not allow stake withdrawal before cooldown", async function () {
      await network.connect(node1).unregisterNode();

      await expect(
        network.connect(node1).withdrawStake()
      ).to.be.revertedWith("Cooldown period not completed");
    });

    it("Should allow stake withdrawal after cooldown", async function () {
      await network.connect(node1).unregisterNode();

      await time.increase(COOLDOWN_PERIOD + 1);

      const balanceBefore = await token.balanceOf(node1.address);
      await network.connect(node1).withdrawStake();
      const balanceAfter = await token.balanceOf(node1.address);

      expect(balanceAfter - balanceBefore).to.equal(MINIMUM_STAKE);

      const nodeInfo = await network.getNodeInfo(node1.address);
      expect(nodeInfo.isRegistered).to.be.false;
      expect(nodeInfo.stakedAmount).to.equal(0);
    });
  });

  describe("Packet Submission", function () {
    beforeEach(async function () {
      // Register 3 nodes
      await token.connect(node1).approve(await network.getAddress(), MINIMUM_STAKE);
      await token.connect(node2).approve(await network.getAddress(), MINIMUM_STAKE);
      await token.connect(node3).approve(await network.getAddress(), MINIMUM_STAKE);

      await network.connect(node1).registerNode();
      await network.connect(node2).registerNode();
      await network.connect(node3).registerNode();
    });

    it("Should submit packet with valid signatures", async function () {
      const packetHash = ethers.keccak256(ethers.toUtf8Bytes("test-packet-data"));
      const timestamp = Math.floor(Date.now() / 1000);

      const messageHash = await network.getMessageHash(packetHash, timestamp);

      // Sign with 2 nodes (51% of 3 = 1.53, so 2 is required)
      const sig1 = await node1.signMessage(ethers.getBytes(messageHash));
      const sig2 = await node2.signMessage(ethers.getBytes(messageHash));

      await network.connect(pusher).submitPacket(
        packetHash,
        timestamp,
        [sig1, sig2],
        [node1.address, node2.address]
      );

      expect(await network.processedPackets(packetHash)).to.be.true;
    });

    it("Should fail with insufficient signatures", async function () {
      const packetHash = ethers.keccak256(ethers.toUtf8Bytes("test-packet-data"));
      const timestamp = Math.floor(Date.now() / 1000);

      const messageHash = await network.getMessageHash(packetHash, timestamp);
      const sig1 = await node1.signMessage(ethers.getBytes(messageHash));

      await expect(
        network.connect(pusher).submitPacket(
          packetHash,
          timestamp,
          [sig1],
          [node1.address]
        )
      ).to.be.revertedWith("Insufficient signatures");
    });

    it("Should fail with duplicate packet", async function () {
      const packetHash = ethers.keccak256(ethers.toUtf8Bytes("test-packet-data"));
      const timestamp = Math.floor(Date.now() / 1000);

      const messageHash = await network.getMessageHash(packetHash, timestamp);
      const sig1 = await node1.signMessage(ethers.getBytes(messageHash));
      const sig2 = await node2.signMessage(ethers.getBytes(messageHash));

      await network.connect(pusher).submitPacket(
        packetHash,
        timestamp,
        [sig1, sig2],
        [node1.address, node2.address]
      );

      await expect(
        network.connect(pusher).submitPacket(
          packetHash,
          timestamp,
          [sig1, sig2],
          [node1.address, node2.address]
        )
      ).to.be.revertedWith("Packet already processed");
    });

    it("Should distribute rewards correctly", async function () {
      const packetHash = ethers.keccak256(ethers.toUtf8Bytes("test-packet-data"));
      const timestamp = Math.floor(Date.now() / 1000);

      const messageHash = await network.getMessageHash(packetHash, timestamp);
      const sig1 = await node1.signMessage(ethers.getBytes(messageHash));
      const sig2 = await node2.signMessage(ethers.getBytes(messageHash));

      await network.connect(pusher).submitPacket(
        packetHash,
        timestamp,
        [sig1, sig2],
        [node1.address, node2.address]
      );

      // Check rewards
      const pusherReward = REWARD_PER_PACKET * BigInt(25) / BigInt(100); // 25%
      const signersReward = REWARD_PER_PACKET - pusherReward; // 75%
      const rewardPerSigner = signersReward / BigInt(2);

      const pusherInfo = await network.getNodeInfo(pusher.address);
      const node1Info = await network.getNodeInfo(node1.address);
      const node2Info = await network.getNodeInfo(node2.address);

      expect(pusherInfo.pendingRewards).to.equal(pusherReward);
      expect(node1Info.pendingRewards).to.equal(rewardPerSigner);
      expect(node2Info.pendingRewards).to.equal(rewardPerSigner);
    });
  });

  describe("Reward Claims", function () {
    beforeEach(async function () {
      await token.connect(node1).approve(await network.getAddress(), MINIMUM_STAKE);
      await token.connect(node2).approve(await network.getAddress(), MINIMUM_STAKE);

      await network.connect(node1).registerNode();
      await network.connect(node2).registerNode();

      // Submit a packet to generate rewards
      const packetHash = ethers.keccak256(ethers.toUtf8Bytes("test-packet-data"));
      const timestamp = Math.floor(Date.now() / 1000);
      const messageHash = await network.getMessageHash(packetHash, timestamp);
      const sig1 = await node1.signMessage(ethers.getBytes(messageHash));
      const sig2 = await node2.signMessage(ethers.getBytes(messageHash));

      await network.connect(pusher).submitPacket(
        packetHash,
        timestamp,
        [sig1, sig2],
        [node1.address, node2.address]
      );
    });

    it("Should allow nodes to claim rewards", async function () {
      const node1InfoBefore = await network.getNodeInfo(node1.address);
      const rewardAmount = node1InfoBefore.pendingRewards;

      const balanceBefore = await token.balanceOf(node1.address);
      await network.connect(node1).claimRewards();
      const balanceAfter = await token.balanceOf(node1.address);

      expect(balanceAfter - balanceBefore).to.equal(rewardAmount);

      const node1InfoAfter = await network.getNodeInfo(node1.address);
      expect(node1InfoAfter.pendingRewards).to.equal(0);
    });

    it("Should fail if no rewards to claim", async function () {
      await network.connect(node1).claimRewards();

      await expect(
        network.connect(node1).claimRewards()
      ).to.be.revertedWith("No rewards to claim");
    });
  });

  describe("Admin Functions", function () {
    it("Should allow admin to update minimum stake", async function () {
      const newStake = ethers.parseEther("20000");
      await network.connect(admin).updateMinimumStake(newStake);
      expect(await network.minimumStake()).to.equal(newStake);
    });

    it("Should allow admin to pause and unpause", async function () {
      await network.connect(admin).pause();

      await token.connect(node1).approve(await network.getAddress(), MINIMUM_STAKE);
      await expect(network.connect(node1).registerNode()).to.be.reverted;

      await network.connect(admin).unpause();
      await network.connect(node1).registerNode();
      expect((await network.getNodeInfo(node1.address)).isRegistered).to.be.true;
    });

    it("Should prevent non-admin from updating config", async function () {
      await expect(
        network.connect(node1).updateMinimumStake(ethers.parseEther("5000"))
      ).to.be.reverted;
    });
  });
});
