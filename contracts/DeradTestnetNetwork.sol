// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts-upgradeable/access/OwnableUpgradeable.sol";
import "@openzeppelin/contracts-upgradeable/proxy/utils/Initializable.sol";
import "@openzeppelin/contracts-upgradeable/proxy/utils/UUPSUpgradeable.sol";
import "@openzeppelin/contracts-upgradeable/utils/PausableUpgradeable.sol";
import "@openzeppelin/contracts-upgradeable/utils/ReentrancyGuardUpgradeable.sol";
import "@openzeppelin/contracts/token/ERC20/IERC20.sol";

/**
 * @title DeradTestnetNetwork
 * @dev Main contract for DePIN ADS-B network with node management, staking, and packet validation
 */
contract DeradTestnetNetwork is
    Initializable,
    OwnableUpgradeable,
    PausableUpgradeable,
    ReentrancyGuardUpgradeable,
    UUPSUpgradeable
{
    // Token contract
    IERC20 public token;

    // Configuration parameters
    uint256 public minimumStake;
    uint256 public pingInterval;
    uint256 public rewardPerPacket;
    uint256 public pusherRewardPercentage;
    uint256 public cooldownPeriod;
    uint256 public maxSignersPerPacket;

    // Node information
    struct NodeInfo {
        bool isRegistered;
        uint256 stakedAmount;
        uint256 lastPingTime;
        bool isOnline;
        uint256 unregisterTime; // timestamp when unregister was initiated
        uint256 pendingRewards;
    }

    mapping(address => NodeInfo) public nodes;
    uint256 public totalRegisteredNodes;
    uint256 public onlineNodesCount;

    // Packet tracking
    mapping(bytes32 => bool) public processedPackets;

    // Events
    event NodeRegistered(address indexed node, uint256 stakedAmount);
    event NodeUnregistered(address indexed node);
    event StakeWithdrawn(address indexed node, uint256 amount);
    event NodePinged(address indexed node, uint256 timestamp);
    event PacketSubmitted(
        bytes32 indexed packetHash,
        address indexed pusher,
        uint256 signerCount,
        uint256 timestamp
    );
    event RewardDistributed(address indexed node, uint256 amount);
    event RewardsClaimed(address indexed node, uint256 amount);
    event ConfigUpdated(string parameter, uint256 newValue);

    /// @custom:oz-upgrades-unsafe-allow constructor
    constructor() {
        _disableInitializers();
    }

    /**
     * @dev Initializes the contract
     * @param _token Address of the reward token contract
     * @param initialOwner Address of the contract owner
     */
    function initialize(address _token, address initialOwner) public initializer {
        __Ownable_init(initialOwner);
        __Pausable_init();
        __ReentrancyGuard_init();
        __UUPSUpgradeable_init();

        token = IERC20(_token);

        // Set default configuration
        minimumStake = 10_000 * 10**18; // 10,000 tokens
        pingInterval = 1320; // 22 minutes in seconds
        rewardPerPacket = 1 * 10**18; // 1 token
        pusherRewardPercentage = 25; // 25%
        cooldownPeriod = 30 days; // 30 days
        maxSignersPerPacket = 100;
    }

    /**
     * @dev Registers a node with stake
     */
    function registerNode() external whenNotPaused nonReentrant {
        require(!nodes[msg.sender].isRegistered, "Node already registered");
        require(
            token.balanceOf(msg.sender) >= minimumStake,
            "Insufficient token balance"
        );

        // Transfer stake to contract
        require(
            token.transferFrom(msg.sender, address(this), minimumStake),
            "Stake transfer failed"
        );

        nodes[msg.sender] = NodeInfo({
            isRegistered: true,
            stakedAmount: minimumStake,
            lastPingTime: block.timestamp,
            isOnline: true,
            unregisterTime: 0,
            pendingRewards: 0
        });

        totalRegisteredNodes++;
        onlineNodesCount++;

        emit NodeRegistered(msg.sender, minimumStake);
    }

    /**
     * @dev Initiates node unregistration with cooldown period
     */
    function unregisterNode() external nonReentrant {
        NodeInfo storage node = nodes[msg.sender];
        require(node.isRegistered, "Node not registered");
        require(node.unregisterTime == 0, "Unregistration already initiated");

        node.unregisterTime = block.timestamp;

        if (node.isOnline) {
            node.isOnline = false;
            onlineNodesCount--;
        }

        emit NodeUnregistered(msg.sender);
    }

    /**
     * @dev Withdraws stake after cooldown period
     */
    function withdrawStake() external nonReentrant {
        NodeInfo storage node = nodes[msg.sender];
        require(node.isRegistered, "Node not registered");
        require(node.unregisterTime > 0, "Unregistration not initiated");
        require(
            block.timestamp >= node.unregisterTime + cooldownPeriod,
            "Cooldown period not completed"
        );

        uint256 amount = node.stakedAmount;
        require(amount > 0, "No stake to withdraw");

        // Clear node data
        node.isRegistered = false;
        node.stakedAmount = 0;
        node.unregisterTime = 0;

        // Transfer stake back to node
        require(token.transfer(msg.sender, amount), "Stake transfer failed");

        emit StakeWithdrawn(msg.sender, amount);
    }

    /**
     * @dev Node sends ping to stay online
     */
    function ping() external {
        NodeInfo storage node = nodes[msg.sender];
        require(node.isRegistered, "Node not registered");
        require(node.unregisterTime == 0, "Node is unregistering");

        bool wasOnline = node.isOnline;

        // Check if node missed ping window
        if (block.timestamp > node.lastPingTime + pingInterval) {
            // Node was offline, now coming back online
            if (wasOnline) {
                node.isOnline = false;
                onlineNodesCount--;
            }
        }

        // Update node status
        node.lastPingTime = block.timestamp;

        if (!node.isOnline) {
            node.isOnline = true;
            onlineNodesCount++;
        }

        emit NodePinged(msg.sender, block.timestamp);
    }

    /**
     * @dev Submits an ADS-B packet with signatures for validation and reward distribution
     * @param packetHash Hash of the ADS-B packet
     * @param timestamp Timestamp of the packet
     * @param signatures Array of signatures from nodes
     * @param signers Array of addresses that signed the packet
     */
    function submitPacket(
        bytes32 packetHash,
        uint256 timestamp,
        bytes[] calldata signatures,
        address[] calldata signers
    ) external whenNotPaused nonReentrant {
        // Verify pusher is a registered and online node
        NodeInfo storage pusherNode = nodes[msg.sender];
        require(pusherNode.isRegistered, "Pusher not registered");
        require(pusherNode.isOnline, "Pusher not online");
        require(pusherNode.unregisterTime == 0, "Pusher is unregistering");

        require(!processedPackets[packetHash], "Packet already processed");
        require(signatures.length == signers.length, "Signature count mismatch");
        require(signatures.length > 0, "No signatures provided");
        require(signatures.length <= maxSignersPerPacket, "Too many signers");
        require(onlineNodesCount > 0, "No online nodes");

        // Calculate required signatures (51% of online nodes)
        uint256 requiredSignatures = (onlineNodesCount * 51) / 100;
        if (requiredSignatures == 0) requiredSignatures = 1;

        require(
            signatures.length >= requiredSignatures,
            "Insufficient signatures"
        );

        bytes32 messageHash = getMessageHash(packetHash, timestamp);

        for (uint256 i = 0; i < signers.length; i++) {
            NodeInfo storage node = nodes[signers[i]];
            require(node.isRegistered, "Signer not registered");
            require(node.isOnline, "Signer not online");
            require(node.unregisterTime == 0, "Signer is unregistering");

            require(
                verifySignature(messageHash, signatures[i], signers[i]),
                "Invalid signature"
            );

            if (i > 0) {
                require(uint160(signers[i]) > uint160(signers[i-1]), "Signers must be sorted and unique");
            }
        }

        processedPackets[packetHash] = true;
        _distributeRewards(msg.sender, signers);

        emit PacketSubmitted(packetHash, msg.sender, signers.length, timestamp);
    }

    /**
     * @dev Internal function to distribute rewards
     * @param pusher Address that submitted the packet
     * @param signers Array of addresses that signed the packet
     */
    function _distributeRewards(address pusher, address[] calldata signers) private {
        uint256 totalReward = rewardPerPacket;
        uint256 pusherReward = (totalReward * pusherRewardPercentage) / 100;
        uint256 signersReward = totalReward - pusherReward;
        uint256 rewardPerSigner = signersReward / signers.length;

        // Distribute pusher reward
        nodes[pusher].pendingRewards += pusherReward;
        emit RewardDistributed(pusher, pusherReward);

        // Distribute signer rewards
        for (uint256 i = 0; i < signers.length; i++) {
            nodes[signers[i]].pendingRewards += rewardPerSigner;
            emit RewardDistributed(signers[i], rewardPerSigner);
        }
    }

    /**
     * @dev Claims accumulated rewards
     */
    function claimRewards() external nonReentrant {
        NodeInfo storage node = nodes[msg.sender];
        uint256 rewards = node.pendingRewards;
        require(rewards > 0, "No rewards to claim");

        node.pendingRewards = 0;

        require(token.transfer(msg.sender, rewards), "Reward transfer failed");

        emit RewardsClaimed(msg.sender, rewards);
    }

    /**
     * @dev Gets the message hash for signing
     * @param packetHash Hash of the packet
     * @param timestamp Timestamp of the packet
     * @return Message hash to be signed
     */
    function getMessageHash(bytes32 packetHash, uint256 timestamp)
        public
        pure
        returns (bytes32)
    {
        return keccak256(abi.encodePacked(packetHash, timestamp));
    }

    /**
     * @dev Verifies a signature
     * @param messageHash Hash of the message
     * @param signature Signature to verify
     * @param signer Expected signer address
     * @return True if signature is valid
     */
    function verifySignature(
        bytes32 messageHash,
        bytes memory signature,
        address signer
    ) public pure returns (bool) {
        bytes32 ethSignedMessageHash = getEthSignedMessageHash(messageHash);
        return recoverSigner(ethSignedMessageHash, signature) == signer;
    }

    /**
     * @dev Gets Ethereum signed message hash
     */
    function getEthSignedMessageHash(bytes32 messageHash)
        public
        pure
        returns (bytes32)
    {
        return keccak256(
            abi.encodePacked("\x19Ethereum Signed Message:\n32", messageHash)
        );
    }

    /**
     * @dev Recovers signer from signature
     */
    function recoverSigner(bytes32 ethSignedMessageHash, bytes memory signature)
        public
        pure
        returns (address)
    {
        (bytes32 r, bytes32 s, uint8 v) = splitSignature(signature);
        return ecrecover(ethSignedMessageHash, v, r, s);
    }

    /**
     * @dev Splits signature into r, s, v components
     */
    function splitSignature(bytes memory sig)
        public
        pure
        returns (bytes32 r, bytes32 s, uint8 v)
    {
        require(sig.length == 65, "Invalid signature length");

        assembly {
            r := mload(add(sig, 32))
            s := mload(add(sig, 64))
            v := byte(0, mload(add(sig, 96)))
        }
    }

    /**
     * @dev Admin function to update minimum stake
     */
    function updateMinimumStake(uint256 _minimumStake) external onlyOwner {
        minimumStake = _minimumStake;
        emit ConfigUpdated("minimumStake", _minimumStake);
    }

    /**
     * @dev Admin function to update ping interval
     */
    function updatePingInterval(uint256 _pingInterval) external onlyOwner {
        pingInterval = _pingInterval;
        emit ConfigUpdated("pingInterval", _pingInterval);
    }

    /**
     * @dev Admin function to update reward per packet
     */
    function updateRewardPerPacket(uint256 _rewardPerPacket) external onlyOwner {
        rewardPerPacket = _rewardPerPacket;
        emit ConfigUpdated("rewardPerPacket", _rewardPerPacket);
    }

    /**
     * @dev Admin function to update pusher reward percentage
     */
    function updatePusherRewardPercentage(uint256 _percentage) external onlyOwner {
        require(_percentage <= 100, "Percentage must be <= 100");
        pusherRewardPercentage = _percentage;
        emit ConfigUpdated("pusherRewardPercentage", _percentage);
    }

    /**
     * @dev Admin function to update max signers per packet
     */
    function updateMaxSignersPerPacket(uint256 _maxSigners) external onlyOwner {
        require(_maxSigners > 0, "Max signers must be > 0");
        maxSignersPerPacket = _maxSigners;
        emit ConfigUpdated("maxSignersPerPacket", _maxSigners);
    }

    /**
     * @dev Admin function to pause the contract
     */
    function pause() external onlyOwner {
        _pause();
    }

    /**
     * @dev Admin function to unpause the contract
     */
    function unpause() external onlyOwner {
        _unpause();
    }

    /**
     * @dev Gets node info
     */
    function getNodeInfo(address node)
        external
        view
        returns (
            bool isRegistered,
            uint256 stakedAmount,
            uint256 lastPingTime,
            bool isOnline,
            uint256 unregisterTime,
            uint256 pendingRewards
        )
    {
        NodeInfo memory info = nodes[node];
        return (
            info.isRegistered,
            info.stakedAmount,
            info.lastPingTime,
            info.isOnline,
            info.unregisterTime,
            info.pendingRewards
        );
    }

    /**
     * @dev Gets total number of registered nodes
     */
    function getTotalRegisteredNodes() external view returns (uint256) {
        return totalRegisteredNodes;
    }

    /**
     * @dev Returns the version of the contract
     */
    function version() public pure returns (string memory) {
        return "1.0.0";
    }

    /**
     * @dev Function that authorizes an upgrade to a new implementation
     */
    function _authorizeUpgrade(address newImplementation)
        internal
        onlyOwner
        override
    {}
}
