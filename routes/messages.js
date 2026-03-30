var express = require("express");
var router = express.Router();
let messageModel = require("../schemas/messages");
let { checkLogin } = require("../utils/authHandler");
let { body, validationResult } = require("express-validator");
let fs = require("fs");
let path = require("path");

// GET /messages/:userID - Lấy toàn bộ message giữa user hiện tại và userID
router.get("/:userID", checkLogin, async function (req, res, next) {
  try {
    const currentUserId = req.user._id;
    const targetUserId = req.params.userID;

    // Kiểm tra userID có hợp lệ không
    if (!targetUserId.match(/^[0-9a-fA-F]{24}$/)) {
      return res.status(400).json({ message: "Invalid user ID format" });
    }

    // Lấy tất cả message giữa 2 user (cả chiều gửi)
    const messages = await messageModel
      .find({
        isDeleted: false,
        $or: [
          { from: currentUserId, to: targetUserId },
          { from: targetUserId, to: currentUserId }
        ]
      })
      .populate("from", "username avatarUrl fullName")
      .populate("to", "username avatarUrl fullName")
      .sort({ createdAt: 1 });

    res.json(messages);
  } catch (error) {
    next(error);
  }
});

// POST /messages - Gửi message
router.post(
  "/",
  checkLogin,
  [
    body("to").notEmpty().withMessage("Recipient user ID is required"),
    body("messageContent").notEmpty().withMessage("Message content is required"),
    body("messageContent.type")
      .isIn(["file", "text"])
      .withMessage("Type must be 'file' or 'text'"),
    body("messageContent.text").notEmpty().withMessage("Text field is required")
  ],
  async function (req, res, next) {
    try {
      // Kiểm tra validation errors
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({ errors: errors.array() });
      }

      const { to, messageContent } = req.body;
      const currentUserId = req.user._id;

      // Kiểm tra "to" user ID
      if (!to.match(/^[0-9a-fA-F]{24}$/)) {
        return res.status(400).json({ message: "Invalid recipient user ID" });
      }

      // Kiểm tra không gửi message cho chính mình
      if (currentUserId.toString() === to) {
        return res.status(400).json({ message: "Cannot send message to yourself" });
      }

      // Kiểm tra nếu type là "file" thì text phải là path file hợp lệ
      if (messageContent.type === "file") {
        const filePath = path.join(__dirname, "..", messageContent.text);
        if (!fs.existsSync(filePath)) {
          return res.status(400).json({ message: "File path is invalid or file does not exist" });
        }
      }

      // Tạo message mới
      const newMessage = new messageModel({
        from: currentUserId,
        to: to,
        messageContent: {
          type: messageContent.type,
          text: messageContent.text
        }
      });

      const savedMessage = await newMessage.save();

      // Populate thông tin user
      await savedMessage.populate("from", "username avatarUrl fullName");
      await savedMessage.populate("to", "username avatarUrl fullName");

      res.status(201).json({
        message: "Message sent successfully",
        data: savedMessage
      });
    } catch (error) {
      next(error);
    }
  }
);

// GET /messages - Lấy message cuối cùng của mỗi user để hiển thị danh sách hội thoại
router.get(
  "/",
  checkLogin,
  async function (req, res, next) {
    try {
      const currentUserId = req.user._id;

      // Lấy tất cả message của user hiện tại
      const messages = await messageModel
        .find({
          isDeleted: false,
          $or: [{ from: currentUserId }, { to: currentUserId }]
        })
        .sort({ createdAt: -1 });

      // Tách riêng user khác mà user hiện tại có message
      const conversationMap = new Map();

      messages.forEach((msg) => {
        const otherUserId =
          msg.from.toString() === currentUserId.toString() ? msg.to : msg.from;
        const key = otherUserId.toString();

        // Nếu chưa có conversation này, thêm message cuối cùng
        if (!conversationMap.has(key)) {
          conversationMap.set(key, msg);
        }
      });

      // Convert Map thành array và populate user information
      const conversations = Array.from(conversationMap.values());

      const result = await messageModel.populate(conversations, [
        { path: "from", select: "username avatarUrl fullName" },
        { path: "to", select: "username avatarUrl fullName" }
      ]);

      res.json(result);
    } catch (error) {
      next(error);
    }
  }
);

module.exports = router;
