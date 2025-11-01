// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts-upgradeable/token/ERC20/ERC20Upgradeable.sol";
import "@openzeppelin/contracts-upgradeable/access/OwnableUpgradeable.sol";
import "@openzeppelin/contracts-upgradeable/proxy/utils/Initializable.sol";
import "@openzeppelin/contracts-upgradeable/proxy/utils/UUPSUpgradeable.sol";

/**
 * @title DeradTestnetToken
 * @dev ERC20 token with UUPS upgradeability
 */
contract DeradTestnetToken is
    Initializable,
    ERC20Upgradeable,
    OwnableUpgradeable,
    UUPSUpgradeable
{
    /// @custom:oz-upgrades-unsafe-allow constructor
    constructor() {
        _disableInitializers();
    }

    /**
     * @dev Initializes the token with name, symbol, and mints total supply
     * @param initialOwner The address that will own the contract
     */
    function initialize(address initialOwner) public initializer {
        __ERC20_init("Derad Testnet Token", "ttDERAD");
        __Ownable_init(initialOwner);
        __UUPSUpgradeable_init();

        // Mint total supply of 1 billion tokens (with 18 decimals)
        _mint(initialOwner, 1_000_000_000 * 10**18);
    }

    /**
     * @dev Function that authorizes an upgrade to a new implementation
     * Only the owner can upgrade the contract
     */
    function _authorizeUpgrade(address newImplementation)
        internal
        onlyOwner
        override
    {}

    /**
     * @dev Returns the version of the contract
     */
    function version() public pure returns (string memory) {
        return "1.0.0";
    }
}
