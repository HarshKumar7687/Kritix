import { AppModel } from "../models/App.js";
import { AppRoleModel } from "../models/AppRole.js";
import { AppPagePermissionModel } from "../models/AppPagePermission.js";
import { AppDataPermissionModel } from "../models/AppDataPermission.js";
import { AppNotificationModel } from "../models/AppNotification.js";
import { AppVersionModel } from "../models/AppVersion.js";
import { ApiIntegrationModel } from "../models/ApiIntegration.js";
import { AppWorkflowModel } from "../models/AppWorkflow.js";
import { AppReusableComponentModel } from "../models/AppReusableComponent.js";
import { AppRecordModel } from "../models/AppRecord.js";
import { EntityModel } from "../models/Entity.js";
import { EntityAutoNumberCounterModel } from "../models/EntityAutoNumberCounter.js";
import { EndUserAccountModel } from "../models/EndUserAccount.js";
import { EntityRelationshipModel } from "../models/EntityRelationship.js";
import { EntityRelationLinkModel } from "../models/EntityRelationLink.js";
import { UserModel } from "../models/User.js";
import { WorkspaceModel } from "../models/Workspace.js";
import { connectToDatabase, disconnectFromDatabase } from "../db/connect.js";

async function createIndexes(): Promise<void> {
  try {
    await connectToDatabase();
    await Promise.all([
      UserModel.createIndexes(),
      WorkspaceModel.createIndexes(),
      AppModel.createIndexes(),
      AppRoleModel.createIndexes(),
      AppPagePermissionModel.createIndexes(),
      AppDataPermissionModel.createIndexes(),
      AppNotificationModel.createIndexes(),
      AppVersionModel.createIndexes(),
      ApiIntegrationModel.createIndexes(),
      AppWorkflowModel.createIndexes(),
      AppReusableComponentModel.createIndexes(),
      EndUserAccountModel.createIndexes(),
      AppRecordModel.createIndexes(),
      EntityModel.createIndexes(),
      EntityAutoNumberCounterModel.createIndexes(),
      EntityRelationshipModel.createIndexes(),
      EntityRelationLinkModel.createIndexes(),
    ]);
    console.info("All Kritix MongoDB indexes are present.");
  } finally {
    await disconnectFromDatabase();
  }
}

createIndexes().catch((error: unknown) => {
  console.error("MongoDB index provisioning failed.", error);
  process.exitCode = 1;
});
