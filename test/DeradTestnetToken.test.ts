import { expect } from "chai";
import { ethers, upgrades } from "hardhat";
import { DeradTestnetToken } from "../typechain-types";
import { SignerWithAddress } from "@nomicfoundation/hardhat-ethers/signers";

describe("DeradTestnetToken", function () {
  let token: DeradTestnetToken;
  let owner: SignerWithAddress;
  let addr1: SignerWithAddress;
  let addr2: SignerWithAddress;

  const TOTAL_SUPPLY = ethers.parseEther("1000000000"); // 1 billion tokens

  beforeEach(async function () {
    [owner, addr1, addr2] = await ethers.getSigners();

    const DeradTestnetToken = await ethers.getContractFactory("DeradTestnetToken");
    token = await upgrades.deployProxy(
      DeradTestnetToken,
      [owner.address],
      { initializer: "initialize", kind: "uups" }
    ) as unknown as DeradTestnetToken;
    await token.waitForDeployment();
  });

  describe("Deployment", function () {
    it("Should set the correct token name and symbol", async function () {
      expect(await token.name()).to.equal("Derad Testnet Token");
      expect(await token.symbol()).to.equal("ttDERAD");
    });

    it("Should set the correct decimals", async function () {
      expect(await token.decimals()).to.equal(18);
    });

    it("Should mint total supply to owner", async function () {
      const balance = await token.balanceOf(owner.address);
      expect(balance).to.equal(TOTAL_SUPPLY);
    });

    it("Should set the correct total supply", async function () {
      expect(await token.totalSupply()).to.equal(TOTAL_SUPPLY);
    });

    it("Should set the correct owner", async function () {
      expect(await token.owner()).to.equal(owner.address);
    });

    it("Should return correct version", async function () {
      expect(await token.version()).to.equal("1.0.0");
    });
  });

  describe("Transfers", function () {
    it("Should transfer tokens between accounts", async function () {
      const amount = ethers.parseEther("100");
      await token.transfer(addr1.address, amount);
      expect(await token.balanceOf(addr1.address)).to.equal(amount);
    });

    it("Should fail if sender doesn't have enough tokens", async function () {
      const initialBalance = await token.balanceOf(addr1.address);
      await expect(
        token.connect(addr1).transfer(owner.address, 1)
      ).to.be.reverted;
    });

    it("Should update balances after transfers", async function () {
      const amount = ethers.parseEther("100");
      const initialOwnerBalance = await token.balanceOf(owner.address);

      await token.transfer(addr1.address, amount);
      await token.transfer(addr2.address, amount);

      const finalOwnerBalance = await token.balanceOf(owner.address);
      expect(finalOwnerBalance).to.equal(initialOwnerBalance - amount - amount);

      const addr1Balance = await token.balanceOf(addr1.address);
      expect(addr1Balance).to.equal(amount);

      const addr2Balance = await token.balanceOf(addr2.address);
      expect(addr2Balance).to.equal(amount);
    });
  });

  describe("Approval", function () {
    it("Should approve tokens for delegated transfer", async function () {
      const amount = ethers.parseEther("100");
      await token.approve(addr1.address, amount);
      expect(await token.allowance(owner.address, addr1.address)).to.equal(amount);
    });

    it("Should allow delegated transfers", async function () {
      const amount = ethers.parseEther("100");
      await token.approve(addr1.address, amount);
      await token.connect(addr1).transferFrom(owner.address, addr2.address, amount);
      expect(await token.balanceOf(addr2.address)).to.equal(amount);
    });
  });

  describe("Upgradeability", function () {
    it("Should prevent non-owner from upgrading", async function () {
      const DeradTestnetTokenV2 = await ethers.getContractFactory("DeradTestnetToken", addr1);
      await expect(
        upgrades.upgradeProxy(await token.getAddress(), DeradTestnetTokenV2)
      ).to.be.reverted;
    });

    it("Should allow owner to upgrade", async function () {
      const DeradTestnetTokenV2 = await ethers.getContractFactory("DeradTestnetToken", owner);
      const upgraded = await upgrades.upgradeProxy(
        await token.getAddress(),
        DeradTestnetTokenV2
      );
      expect(await upgraded.getAddress()).to.equal(await token.getAddress());
    });
  });
});
