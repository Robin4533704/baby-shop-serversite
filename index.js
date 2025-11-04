import dotenv from "dotenv";
import cors from "cors";
import express from "express";
import { MongoClient, ServerApiVersion, ObjectId } from "mongodb";
import admin from "firebase-admin";
import path from "path";
import { fileURLToPath } from "url";
import fs from "fs";
import axios from "axios";
import FormData from "form-data"; // npm install form-data
import multer from "multer";
// import Stripe from "stripe";



// const stripe = new Stripe(process.env.STRIPE_SECRET_KEY); 
const storage = multer.memoryStorage();
const upload = multer({ 
  storage,
  limits: {
    fileSize: 5 * 1024 * 1024, // 5MB limit
  },
  fileFilter: (req, file, cb) => {
    if (file.mimetype.startsWith('image/')) {
      cb(null, true);
    } else {
      cb(new Error('Only image files are allowed!'), false);
    }
  }
});
// Fix __dirname for ES module
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

dotenv.config();


const app = express();
const port = process.env.PORT || 5000;

app.use(cors({
  origin: ["http://localhost:5173"],
  methods: ["GET", "POST", "PUT", "DELETE", "PATCH"], // PATCH added
  credentials: true
}));


app.use(express.json());

// Load Firebase service account using fs
const serviceAccountPath = path.join(__dirname, "baby-shop-apps-firebase-adminsdk-fbsvc-8551f92226.json");
const serviceAccount = JSON.parse(fs.readFileSync(serviceAccountPath, "utf-8"));

// Initialize Firebase Admin
admin.initializeApp({
  credential: admin.credential.cert(serviceAccount),
  storageBucket: "baby-shop-apps.appspot.com",
});
// MongoDB setup
const uri =`mongodb+srv://${process.env.DB_USER}:${process.env.DB_PASS}@cluster0.dvaruep.mongodb.net/Baby-shop-Apps?appName=Cluster0`;
const client = new MongoClient(uri, { serverApi: { version: ServerApiVersion.v1, strict: true, deprecationErrors: true } });


// collections.js বা index.js-এ
let usersCollection;
let productsCollection;
let reviewsCollection;
let categoriesCollection;
let  ordersCollection;
let SubscriberCollection
async function run() {
  try {
    await client.connect();
    console.log("✅ Connected to MongoDB successfully!");

    const db = client.db("babyShopDB");
    productsCollection = db.collection("products");
    usersCollection = db.collection("users");
    categoriesCollection = db.collection("categories");
    reviewsCollection = db.collection("reviews");
    ordersCollection =db.collection("orders")
    SubscriberCollection=db.collection("Subscriber")

    console.log("✅ Collections initialized");
  } catch (err) {
    console.error("❌ MongoDB connection error:", err);
  }
}

// Helper function to get collections
export async function getCollections() {
  if (!usersCollection || !productsCollection) {
    await run(); // Ensure collections are initialized
  }
  return { usersCollection, productsCollection, reviewsCollection, categoriesCollection };
}

export { run };


const verifyFBToken = async (req, res, next) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return res.status(401).json({ message: "Unauthorized access (no token)" });
  }

  const token = authHeader.split(" ")[1];

  try {
    const decoded = await admin.auth().verifyIdToken(token);
    req.decodedEmail = decoded.email; // ✅ Correct email assign
    next();
  } catch (error) {
    console.log("❌ Firebase token verify failed:", error.message);
    return res.status(403).json({ message: "Forbidden access (invalid token)" });
  }
};


const verifyAdmin = async (req, res, next) => {
  try {
    if (!req.decodedEmail) {
      console.error("verifyAdmin error: decodedEmail missing");
      return res.status(401).json({ success: false, message: "Unauthorized" });
    }

    const email = req.decodedEmail; // firebase token থেকে আসা
    const user = await usersCollection.findOne({ email });
    if (!user?.role || user.role !== "admin") {
      return res.status(403).json({ success: false, message: "Forbidden: Admins only" });
    }

    next();
  } catch (error) {
    console.error("verifyAdmin error:", error);
    res.status(500).json({ success: false, message: "Server error" });
  }
};


app.get("/users", verifyFBToken,verifyAdmin, async (req, res) => {
  try {
    console.log("🔹 /users route hit");
    
    if (!usersCollection) {
      console.log("⚠️ usersCollection is not initialized!");
      return res.status(500).json({ success: false, message: "DB not ready" });
    }

    const users = await usersCollection.find().toArray();
    console.log("✅ Users fetched:", users.length);

    res.json({ success: true, users });
  } catch (error) {
    console.error("❌ Fetch users failed:", error);
    res.status(500).json({ success: false, message: "Server error" });
  }
});


// backend user creation route (যদি না থাকে)
app.post('/users', async (req, res) => {
  try {
    const { email, displayName, photoURL, uid } = req.body;
    
    // Check if user already exists
    const existingUser = await User.findOne({ email });
    if (existingUser) {
      return res.status(200).json({ 
        success: true, 
        data: existingUser 
      });
    }
    
    // Create new user
    const newUser = new User({
      uid,
      email,
      displayName,
      photoURL,
      role: 'user', // default role
      createdAt: new Date()
    });
    
    await newUser.save();
    
    res.status(201).json({
      success: true,
      data: newUser
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});


app.get("/users/:email/role", verifyFBToken, async (req, res) => {
  try {
    const email = decodeURIComponent(req.params.email).toLowerCase(); 
    console.log("🚀 Fetching role for email:", email);

    // Case-insensitive search
    const dbUser = await usersCollection.findOne({ email: { $regex: `^${email}$`, $options: "i" } });

    if (!dbUser) {
      console.warn("⚠️ User not found in DB:", email);
      return res.status(404).json({ success: false, message: "User not found" });
    }

    console.log("✅ User found:", dbUser.email, "Role:", dbUser.role);
    res.json({ success: true, role: dbUser.role || "user", user: dbUser });
  } catch (error) {
    console.error("🔥 Error fetching user role:", error);
    res.status(500).json({ success: false, message: "Server error" });
  }
});


app.patch("/users/:id/role", verifyFBToken, verifyAdmin, async (req, res) => {
  try {
    const userId = req.params.id;
    console.log("Received userId:", userId);

    // প্রথমে যাচাই করুন userId এর ফরম্যাটটি সঠিক কি না
    if (!ObjectId.isValid(userId)) {
      console.log('Is userId valid?', ObjectId.isValid(userId));
      return res.status(400).json({ success: false, message: "Invalid user ID" });
    }

    const userObjectId = new ObjectId(userId);
    const { role } = req.body;

    // Role validation
    if (!["user", "admin"].includes(role)) {
      console.log("❌ Invalid role provided");
      return res.status(400).json({ 
        success: false, 
        message: "Invalid role. Must be 'user' or 'admin'" 
      });
    }

    // ইউজার খোঁজা
    const user = await usersCollection.findOne({ _id: userObjectId });
    if (!user) {
      console.log("❌ User not found");
      return res.status(404).json({ 
        success: false, 
        message: "User not found" 
      });
    }

    // Role আপডেট করা
    const result = await usersCollection.updateOne(
      { _id: userObjectId },
      { 
        $set: { 
          role: role,
          updatedAt: new Date()
        } 
      }
    );

    console.log("📊 Update result:", result);

    if (result.modifiedCount === 1) {
      console.log("✅ Role updated successfully");
      res.json({ 
        success: true, 
        message: `User role updated to ${role} successfully`,
        data: { 
          userId, 
          role,
          previousRole: user.role
        }
      });
    } else {
      console.log("❌ No documents modified");
      res.status(400).json({ 
        success: false, 
        message: "Failed to update user role - no changes made" 
      });
    }
  } catch (err) {
    console.error("💥 PATCH /users/:id/role error:", err);
    res.status(500).json({ 
      success: false, 
      message: "Server error while updating user role",
      error: err.message 
    });
  }
});

// DELETE /users/:id - remove a user (admin only)
app.delete("/users/:id", verifyFBToken, verifyAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    
    console.log("Deleting user:", id);

    // Check if user exists
    const user = await usersCollection.findOne({ _id: new ObjectId(id) });
    if (!user) {
      return res.status(404).json({ 
        success: false, 
        message: "User not found" 
      });
    }

    // Prevent self-deletion (optional)
    if (req.user.uid === user.uid) {
      return res.status(400).json({ 
        success: false, 
        message: "Cannot delete your own account" 
      });
    }

    const result = await usersCollection.deleteOne({ _id: new ObjectId(id) });
    
    if (result.deletedCount === 1) {
      res.json({ 
        success: true, 
        message: "User deleted successfully",
        data: { deletedUserId: id }
      });
    } else {
      res.status(400).json({ 
        success: false, 
        message: "Failed to delete user" 
      });
    }
  } catch (err) {
    console.error("DELETE /users/:id error:", err);
    res.status(500).json({ 
      success: false, 
      message: "Server error while deleting user",
      error: err.message 
    });
  }
});
 // Get user by email
    app.get('/users/:email', async (req, res) => {
      try {
        const { email } = req.params;
        const user = await usersCollection.findOne({ email });

        if (!user) {
          return res.status(404).json({
            success: false,
            message: 'User not found'
          });
        }

        res.json({
          success: true,
          data: user
        });
      } catch (error) {
        res.status(500).json({
          success: false,
          message: 'Failed to fetch user',
          error: error.message
        });
      }
    });

app.get("/users/role", async (req, res) => {
  const email = req.query.email;
  const user = await usersCollection.findOne({ email });

  if (!user) {
    return res.status(404).json({ success: false, message: "User not found" });
  }

  return res.json({ success: true, role: user.role });
});

// server.js / index.js
app.get('/products', async (req, res) => {
  try {
    // সব products fetch করবে
    const products = await productsCollection
      .find({})     
      .sort({ createdAt: -1 }) 
      .toArray();

    // stock info add করতে চাইলে
    const productsWithStock = products.map(prod => ({
      ...prod,
      inStock: prod.stock > 0
    }));

    res.json({
      success: true,
      data: productsWithStock,
      totalProducts: productsWithStock.length
    });
  } catch (error) {
    console.error('Products fetch error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch products',
      error: error.message
    });
  }
});


// Admin product management routes
app.put('/products/:id', verifyFBToken, verifyAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const updateData = {
      ...req.body,
      updatedAt: new Date()
    };

    const result = await productsCollection.updateOne(
      { _id: new ObjectId(id) },
      { $set: updateData }
    );

    if (result.matchedCount === 0) {
      return res.status(404).json({ success: false, message: 'Product not found' });
    }

    res.json({ 
      success: true, 
      message: 'Product updated successfully',
      data: updateData
    });
  } catch (error) {
    console.error('PUT /products/:id error:', error);
    res.status(500).json({ success: false, message: 'Server error' });
  }
});

// Delete product (Admin only)
app.delete('/products/:id', verifyFBToken, verifyAdmin, async (req, res) => {
  try {
    const { id } = req.params;

    const result = await productsCollection.deleteOne({ 
      _id: new ObjectId(id) 
    });

    if (result.deletedCount === 0) {
      return res.status(404).json({ success: false, message: 'Product not found' });
    }

    res.json({ success: true, message: 'Product deleted successfully' });
  } catch (error) {
    console.error('DELETE /products/:id error:', error);
    res.status(500).json({ success: false, message: 'Server error' });
  }
});

app.get("/products/:id", verifyFBToken, async (req, res) => {
  const id = req.params.id;

  if (!ObjectId.isValid(id)) {
    return res.status(400).json({ success: false, message: "Invalid product ID" });
  }

  try {
    const product = await productsCollection.findOne({ _id: new ObjectId(id) });

    if (!product) {
      return res.status(404).json({ success: false, message: "Product not found" });
    }

    res.json({ success: true, product });
  } catch (err) {
    console.error(`❌ Product fetch error for ID ${id}:`, err);
    res.status(500).json({ success: false, message: "Server error" });
  }
});
    // Create new product
    app.post('/products', async (req, res) => {
      try {
        const product = req.body;
        
        // Validation
        if (!product.name || !product.price || !product.category) {
          return res.status(400).json({
            success: false,
            message: 'Name, price, and category are required'
          });
        }

        const result = await productsCollection.insertOne({
          ...product,
          createdAt: new Date(),
          updatedAt: new Date()
        });

        res.status(201).json({
          success: true,
          message: 'Product created successfully',
          data: {
            insertedId: result.insertedId,
            ...product
          }
        });
      } catch (error) {
        res.status(500).json({
          success: false,
          message: 'Failed to create product',
          error: error.message
        });
      }
    });

app.get("/categories", async (req, res) => {
  try {
    const { categoriesCollection } = await getCollections();
    const categories = await categoriesCollection.find().toArray();

    const formattedCategories = categories.map(cat => ({
      label: cat.name,
      value: cat.name,
      count: 0
    }));

    res.json({ success: true, data: formattedCategories });
  } catch (err) {
    console.error("Error fetching categories:", err);
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get("/orders", verifyFBToken, async (req, res) => {
  try {
    console.log("🔐 Decoded email from Firebase:", req.decodedEmail);
    console.log("📩 Query email:", req.query.email);

    const userEmail = req.decodedEmail;
    const queryEmail = req.query.email;

    if (!queryEmail) {
      return res.status(400).json({ success: false, message: "Email is required" });
    }

    if (!userEmail) {
      return res.status(401).json({
        success: false,
        message: "Unauthorized: Token email missing"
      });
    }

    if (userEmail !== queryEmail) {
      console.log("⛔ Email mismatch:", userEmail, queryEmail);
      return res.status(403).json({
        success: false,
        message: "Unauthorized request: You can't access others orders"
      });
    }

    const orders = await ordersCollection.find({ email: queryEmail }).toArray();
    console.log("✅ Orders fetched:", orders.length);

    return res.json({ success: true, orders });

  } catch (error) {
    console.error("❌ Orders fetch failed:", error);
    res.status(500).json({ success: false, message: "Server error" });
  }
});
app.post("/orders", async (req, res) => {
  try {
    const orderData = req.body;

    // createdAt & updatedAt add করা ভালো
    orderData.createdAt = new Date();
    orderData.updatedAt = new Date();

    const result = await ordersCollection.insertOne(orderData);

    res.json({ success: true, orderId: result.insertedId });
  } catch (err) {
    console.error(err);
    res.status(500).json({ success: false, message: "Failed to create order" });
  }
});

// ✅ Get products by category
app.get("/products/category/:category", async (req, res) => {
  try {
    const category = req.params.category;
    const products = await productsCollection.find({ category }).toArray();

    res.json({ success: true, data: products });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

app.get("/reviews/product/:productId", async (req, res) => {
  try {
    const { productId } = req.params;

    if (!ObjectId.isValid(productId)) {
     
      return res.status(400).json({ success: false, message: "Invalid productId" });
    }

    const reviews = await reviewsCollection.find({ productId: new ObjectId(productId) })
      .sort({ createdAt: -1 })
      .toArray();

    res.json({ success: true, data: reviews });
  } catch (err) {
    console.error("GET /reviews/product/:productId error:", err);
    res.status(500).json({ success: false, message: "Server error" });
  }
});
app.post("/reviews", verifyFBToken, async (req, res) => {
  try {
    const { productId, rating, comment } = req.body;
    
    // ডিটেইলড ভ্যালিডেশন
    if (!productId) {
      console.log("Missing productId in request"); // <-- লগ
      return res.status(400).json({ success: false, message: "Product ID is required" });
    }
    if (!rating || rating < 1 || rating > 5) {
       console.log("Invalid rating:", rating); // <-- লগ
      return res.status(400).json({ success: false, message: "Rating must be between 1-5" });
    }
    if (!comment || comment.trim().length === 0) {
       console.log("Empty comment detected"); // <-- লগ
      return res.status(400).json({ success: false, message: "Comment is required" });
    }

    // ObjectId ভ্যালিডেশন
    if (!ObjectId.isValid(productId)) {
       console.log("Invalid ObjectId format:", productId); // <-- লগ
      return res.status(400).json({ success: false, message: "Invalid product ID format" });
    }

    const newReview = {
      productId: new ObjectId(productId),
      userName: req.user.name || "Anonymous",
      rating: Number(rating),
      comment: comment.trim(),
      createdAt: new Date(),
    };

    console.log("New review:", newReview); // লগ যোগ করুন
    
    const result = await reviewsCollection.insertOne(newReview);
      console.log("New review object to insert:", newReview); // <-- লগ
    res.status(201).json({ 
      success: true, 
      data: { ...newReview, _id: result.insertedId } 
    });
    
  } catch (err) {
    console.error("POST /reviews error:", err);
    
    // স্পেসিফিক error messages
    if (err.name === 'MongoError') {
      console.log("Review inserted with _id:", result.insertedId); // <-- লগ
      return res.status(500).json({ success: false, message: "Database error" });
    }
    
    res.status(500).json({ success: false, message: "Server error: " + err.message });
  }
});
// Delete a review (admin only)
app.delete("/reviews/:id", verifyFBToken, verifyAdmin, async (req, res) => {
  try {
    const { id } = req.params;

    await reviewsCollection.deleteOne({ _id: new ObjectId(id) });

    res.json({ success: true, message: "Review deleted successfully" });
  } catch (err) {
    console.error("DELETE /reviews/:id error:", err);
    res.status(500).json({ success: false, message: "Server error" });
  }
});
// Add this route before your other routes
app.post('/upload-image', upload.single('image'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({
        success: false,
        message: 'No image file provided'
      });
    }

    // Check file size
    if (req.file.size > 5 * 1024 * 1024) {
      return res.status(400).json({
        success: false,
        message: 'File size too large. Maximum 5MB allowed.'
      });
    }

    // Create form data for ImgBB
    const formData = new FormData();
    formData.append('image', req.file.buffer.toString('base64'));

    // Upload to ImgBB
    const imgbbResponse = await axios.post(
      `https://api.imgbb.com/1/upload?key=${process.env.IMGBB_API_KEY}`,
      formData,
      {
        headers: {
          ...formData.getHeaders(),
        },
      }
    );

    if (imgbbResponse.data.success) {
      res.json({
        success: true,
        message: 'Image uploaded successfully',
        url: imgbbResponse.data.data.display_url
      });
    } else {
      throw new Error('ImgBB upload failed');
    }

  } catch (error) {
    console.error('Image upload error:', error);
    
    if (error.response?.data?.error?.message) {
      return res.status(400).json({
        success: false,
        message: error.response.data.error.message
      });
    }

    res.status(500).json({
      success: false,
      message: 'Image upload failed. Please try again.'
    });
  }
});

// GET /stats - dashboard statistics (admin only)
app.get("/stats", verifyFBToken, verifyAdmin, async (req, res) => {
  try {
    const totalUsers = await usersCollection.countDocuments();
    const totalAdmins = await usersCollection.countDocuments({ role: "admin" });
    const totalCustomers = await usersCollection.countDocuments({ role: "user" });
    const oneWeekAgo = new Date();
    oneWeekAgo.setDate(oneWeekAgo.getDate() - 7);
    const newUsersThisWeek = await usersCollection.countDocuments({ createdAt: { $gte: oneWeekAgo } });

    res.json({
      success: true,
      data: { totalUsers, totalAdmins, totalCustomers, newUsersThisWeek }
    });
  } catch (err) {
    console.error("GET /stats error:", err);
    res.status(500).json({ success: false, message: err.message });
  }
});

app.get("/seed/status", (req, res) => {
  const hasData = products.length > 0;
  const recentProducts = products.slice(-5).reverse(); // last 5
  res.json({
    success: true,
    data: {
      totalProducts: products.length,
      categories,
      hasData,
      recentProducts,
    },
  });
});

app.post("/seed/products", (req, res) => {
  products = [...fakeProducts]; // replace database with fake data
  res.json({ success: true, message: "10 fake products added successfully!" });
});


// -----------------------
app.delete("/seed/products", (req, res) => {
  products = [];
  res.json({ success: true, message: "All products deleted successfully!" });
});

 app.get('/', async (req, res) => {
  try {
    const {
      page = 4,
      limit = 6,
      search,
      category,
      sortBy = 'latest',
      minPrice,
      maxPrice,
      rating,
      inStock
    } = req.query;

    let query = {};

    if (search) {
      query.$or = [
        { name: { $regex: search, $options: 'i' } },
        { description: { $regex: search, $options: 'i' } }
      ];
    }

    if (category && category !== 'all') {
      query.category = category;
    }

    if (minPrice || maxPrice) {
      query.price = {};
      if (minPrice) query.price.$gte = Number(minPrice);
      if (maxPrice) query.price.$lte = Number(maxPrice);
    }

    if (rating) {
      query.rating = { $gte: Number(rating) };
    }

    if (inStock !== undefined) {
      query.stock = inStock === 'true' ? { $gt: 0 } : 0;
    }

    let sortOptions = {};
    switch (sortBy) {
      case 'price-low': sortOptions.price = 1; break;
      case 'price-high': sortOptions.price = -1; break;
      case 'rating': sortOptions.rating = -1; break;
      case 'name': sortOptions.name = 1; break;
      default: sortOptions.createdAt = -1;
    }

    const skip = (page - 1) * limit;

    // ✅ এখানে Product এর পরিবর্তে productsCollection ব্যবহার
    const products = await productsCollection
      .find(query)
      .sort(sortOptions)
      .skip(skip)
      .limit(Number(limit))
      .toArray();

    const totalProducts = await productsCollection.countDocuments(query);

    res.json({
      products,
      pagination: {
        page: Number(page),
        limit: Number(limit),
        totalPages: Math.ceil(totalProducts / limit),
        totalProducts
      }
    });

  } catch (error) {
    console.error('Error fetching products:', error);
    res.status(500).json({ message: 'Server error' });
  }
});


// আপনার server.js-এ এই APIs গুলো যোগ করুন (existing code-এর পরে)

// Revenue and Analytics APIs
app.get("/admin/revenue/stats", verifyFBToken, verifyAdmin, async (req, res) => {
  try {
    // Get date ranges
    const today = new Date();
    const startOfToday = new Date(today.setHours(0, 0, 0, 0));
    const startOfWeek = new Date(today.setDate(today.getDate() - 7));
    const startOfMonth = new Date(today.getFullYear(), today.getMonth(), 1);
    const startOfYear = new Date(today.getFullYear(), 0, 1);

    // Basic stats from existing collections
    const totalUsers = await usersCollection.countDocuments();
    const totalProducts = await productsCollection.countDocuments();
    const totalAdmins = await usersCollection.countDocuments({ role: "admin" });
    
    // Mock revenue data - you can replace this with actual orders data
    const revenueStats = {
      totalRevenue: 12500.75,
      todayRevenue: 450.25,
      weeklyRevenue: 3200.50,
      monthlyRevenue: 12500.75,
      averageOrderValue: 85.75,
      totalOrders: 146,
      pendingOrders: 12,
      completedOrders: 134
    };

    res.json({
      success: true,
      data: {
        ...revenueStats,
        totalUsers,
        totalProducts,
        totalAdmins,
        usersThisMonth: 23,
        conversionRate: 4.2
      }
    });
  } catch (err) {
    console.error("GET /admin/revenue/stats error:", err);
    res.status(500).json({ success: false, message: err.message });
  }
});

// Sales analytics with date range
app.get("/admin/revenue/analytics", verifyFBToken, verifyAdmin, async (req, res) => {
  try {
    const { period = "monthly" } = req.query;
    
    // Mock analytics data
    const analyticsData = {
      revenueTrend: [
        { month: "Jan", revenue: 8500, orders: 98 },
        { month: "Feb", revenue: 9200, orders: 105 },
        { month: "Mar", revenue: 11000, orders: 128 },
        { month: "Apr", revenue: 9800, orders: 112 },
        { month: "May", revenue: 12500, orders: 146 },
        { month: "Jun", revenue: 14200, orders: 165 }
      ],
      topProducts: [
        { name: "Baby Bodysuit Set", revenue: 2450, units: 89 },
        { name: "Educational Toys", revenue: 1890, units: 67 },
        { name: "Baby Care Kit", revenue: 1675, units: 45 },
        { name: "Nursing Pillow", revenue: 1420, units: 38 },
        { name: "Baby Stroller", revenue: 1280, units: 12 }
      ],
      categoryPerformance: [
        { category: "Clothing", revenue: 5200, percentage: 36.6 },
        { category: "Toys", revenue: 3800, percentage: 26.8 },
        { category: "Feeding", revenue: 2850, percentage: 20.1 },
        { category: "Care", revenue: 2350, percentage: 16.5 }
      ],
      customerMetrics: {
        returningCustomers: 67,
        newCustomers: 32,
        averageSpend: 85.75,
        topLocation: "Dhaka"
      }
    };

    res.json({
      success: true,
      data: analyticsData
    });
  } catch (err) {
    console.error("GET /admin/revenue/analytics error:", err);
    res.status(500).json({ success: false, message: err.message });
  }
});

// Monthly revenue breakdown
app.get("/admin/revenue/monthly", verifyFBToken, verifyAdmin, async (req, res) => {
  try {
    const monthlyRevenue = [
      { month: "January", revenue: 8500, growth: 12.5 },
      { month: "February", revenue: 9200, growth: 8.2 },
      { month: "March", revenue: 11000, growth: 19.6 },
      { month: "April", revenue: 9800, growth: -10.9 },
      { month: "May", revenue: 12500, growth: 27.6 },
      { month: "June", revenue: 14200, growth: 13.6 }
    ];

    res.json({
      success: true,
      data: monthlyRevenue
    });
  } catch (err) {
    console.error("GET /admin/revenue/monthly error:", err);
    res.status(500).json({ success: false, message: err.message });
  }
});

// Monthly revenue breakdown
app.get("/admin/revenue/monthly", verifyFBToken, verifyAdmin, async (req, res) => {
  try {
    const monthlyRevenue = [
      { month: "January", revenue: 8500, growth: 12.5 },
      { month: "February", revenue: 9200, growth: 8.2 },
      { month: "March", revenue: 11000, growth: 19.6 },
      { month: "April", revenue: 9800, growth: -10.9 },
      { month: "May", revenue: 12500, growth: 27.6 },
      { month: "June", revenue: 14200, growth: 13.6 }
    ];

    res.json({
      success: true,
      data: monthlyRevenue
    });
  } catch (err) {
    console.error("GET /admin/revenue/monthly error:", err);
    res.status(500).json({ success: false, message: err.message });
  }
});

// ✅ Get Recent Orders (Last 10)
app.get("/recent-orders", async (req, res) => {
  try {
    const orders = await ordersCollection
      .find({})
      .sort({ createdAt: -1 })
      .limit(10)
      .toArray();

    res.send(orders);
  } catch (err) {
    console.error("❌ Error fetching recent orders:", err);
    res.status(500).send({ message: "Server Error" });
  }
});

app.patch("/users/profile", verifyFBToken, async (req, res) => {
  try {
    const userId = req.user.uid;  // ✅ uid extract
    const { name, email, phone, bio } = req.body;

    const result = await usersCollection.updateOne(
      { uid: userId },
      { $set: { name, email, phone, bio, updatedAt: new Date() } }
    );

    if (result.matchedCount === 0) {
      return res.status(404).json({ success: false, message: "User not found" });
    }

    res.json({ success: true, message: "Profile updated successfully" });
  } catch (err) {
    console.error("Profile update error:", err);
    res.status(500).json({ success: false, message: "Failed to update profile", error: err.message });
  }
});


// Change Password API
app.patch("/users/security", verifyFBToken, async (req, res) => {
  const userId = req.user.uid;
  const { newPassword } = req.body;
  // TODO: hash password before storing
  const result = await usersCollection.updateOne(
    { uid: userId },
    { $set: { password: newPassword, updatedAt: new Date() } }
  );
  if (result.matchedCount === 0)
    return res.status(404).json({ success:false, message:"User not found" });
  res.json({ success:true, message:"Password updated successfully" });
});

// Notification Preferences API
app.patch("/users/notifications", verifyFBToken, async (req, res) => {
  const userId = req.user.uid;
  const notifications = req.body;
  const result = await usersCollection.updateOne(
    { uid: userId },
    { $set: { notifications, updatedAt: new Date() } }
  );
  if (result.matchedCount === 0)
    return res.status(404).json({ success:false, message:"User not found" });
  res.json({ success:true, message:"Notifications updated successfully" });
});

// Appearance Settings API
app.patch("/users/appearance", verifyFBToken, async (req, res) => {
  const userId = req.user.uid;
  const appearance = req.body;
  const result = await usersCollection.updateOne(
    { uid: userId },
    { $set: { appearance, updatedAt: new Date() } }
  );
  if (result.matchedCount === 0)
    return res.status(404).json({ success:false, message:"User not found" });
  res.json({ success:true, message:"Appearance updated successfully" });
});
// Express.js উদাহরণ
app.get("/users/settings", verifyFBToken, async (req, res) => {
  const userId = req.user.uid;
  const user = await usersCollection.findOne(
    { uid: userId },
    { projection: { name:1,email:1,phone:1,bio:1,notifications:1,appearance:1 } }
  );
  if (!user) return res.status(404).json({ success:false, message:"User not found" });
  res.json({
    success:true,
    data: {
      profile: { name:user.name, email:user.email, phone:user.phone, bio:user.bio },
      notifications: user.notifications || {},
      appearance: user.appearance || {}
    }
  });
});
// Test route - temporaryভাবে add করুন
app.patch("/test-profile", verifyFBToken, async (req, res) => {
  try {
    console.log("✅ Test route hit successfully!");
    console.log("👤 User:", req.user);
    
    res.json({
      success: true,
      message: "Test route working!",
      user: req.user
    });
  } catch (err) {
    console.error("Test route error:", err);
    res.status(500).json({
      success: false,
      message: "Test route failed"
    });
  }
}); 

app.post("/orders", async (req, res) => {
  try {
    const orderItem = req.body;

    if (!orderItem.userId || !orderItem.productId) {
      return res.status(400).json({ success: false, message: "Missing required fields" });
    }

    // Check if product already in orders for this user
    const existing = await db.collection("orders").findOne({
      userId: orderItem.userId,
      productId: orderItem.productId,
      status: "cart", // শুধু Cart status এর জন্য
    });

    if (existing) {
      // Increase quantity if already exists
      const updated = await db.collection("orders").updateOne(
        { _id: existing._id },
        { $inc: { quantity: orderItem.quantity || 1 } }
      );
      return res.json({ success: true, data: updated });
    }

    // Add new cart item as order with status "cart"
    const result = await db.collection("orders").insertOne({
      ...orderItem,
      status: "cart", // later "paid" or "pending"
      createdAt: new Date(),
    });

    res.json({ success: true, data: result });
  } catch (err) {
    console.error(err);
    res.status(500).json({ success: false, message: err.message });
  }
});

// ---------------- Get User Cart ----------------
app.get("/orders/cart/:userId", async (req, res) => {
  try {
    const { userId } = req.params;
    const items = await db.collection("orders").find({ userId, status: "cart" }).toArray();
    res.json({ success: true, data: items });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// Checkout / Place Order
app.post("/orders/checkout", async (req, res) => {
  const { userId, billing, paymentMethod } = req.body;

  try {
    const result = await db.collection("orders").updateMany(
      { userId, status: "cart" },
      { $set: { status: "pending", billing, paymentMethod, paidAt: new Date() } }
    );

    res.json({ success: true, message: "Order placed successfully", modifiedCount: result.modifiedCount });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});



// GET addresses
app.get("/users/addresses", async (req, res) => {
  try {
    const { email } = req.query;
    if (!email) return res.status(400).json({ success: false, message: "Email required" });

    const addresses = await Address.find({ userEmail: email });
    res.json({ success: true, addresses });
  } catch (err) {
    console.error(err);
    res.status(500).json({ success: false, message: "Failed to fetch addresses" });
  }
});

// POST new address
app.post("/users/addresses", async (req, res) => {
  try {
    const { email, ...addressData } = req.body;
    if (!email) return res.status(400).json({ success: false, message: "Email required" });

    const newAddress = new Address({ userEmail: email, ...addressData });
    const savedAddress = await newAddress.save();
    res.json({ success: true, address: savedAddress });
  } catch (err) {
    console.error(err);
    res.status(500).json({ success: false, message: "Failed to add address" });
  }
});

// POST /create-payment-intent
app.post("/create-payment-intent", async (req, res) => {
  try {
    const { amount, currency = "bdt" } = req.body; // amount in smallest unit (paisa)
    
    const paymentIntent = await stripe.paymentIntents.create({
      amount,
      currency,
    });

    res.json({ success: true, clientSecret: paymentIntent.client_secret });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// POST /subscribe
    app.post("/subscribe", async (req, res) => {
      const { email } = req.body;

      if (!email) return res.status(400).json({ success: false, message: "Email is required" });

      try {
        const exists = await SubscriberCollection.findOne({ email });
        if (exists) return res.json({ success: false, message: "Email already subscribed" });

        await SubscriberCollection.insertOne({ email, subscribedAt: new Date() });
        res.json({ success: true, message: "Subscribed successfully" });
      } catch (err) {
        console.error(err);
        res.status(500).json({ success: false, message: "Server error" });
      }
    });

  

run().catch(console.dir);

// Start server
app.listen(port, () => {
  console.log(`🚀 Baby Shop Server running on port ${port}`);
 
 
});

// Graceful shutdown
process.on('SIGINT', async () => {
  console.log('🛑 Shutting down server gracefully...');
  await client.close();
  console.log('✅ MongoDB connection closed');
  process.exit(0);
});

// Handle uncaught exceptions
process.on('uncaughtException', (error) => {
  console.error('❌ Uncaught Exception:', error);
  process.exit(1);
});

