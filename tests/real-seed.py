# Fills a local emulator of AWS (moto) with a small company. Never use it with a real address.
import sys, boto3
at = sys.argv[1]
assert at.startswith("http://127.0.0.1:")
def c(s, r="eu-west-3"): return boto3.client(s, region_name=r, endpoint_url=at, aws_access_key_id="test", aws_secret_access_key="test")
ec2 = c("ec2"); name = lambda n, t: [{"ResourceType": t, "Tags": [{"Key": "Name", "Value": n}]}]
vpc = ec2.create_vpc(CidrBlock="10.0.0.0/16", TagSpecifications=name("boutique", "vpc"))["Vpc"]["VpcId"]
subs = [ec2.create_subnet(VpcId=vpc, CidrBlock=f"10.0.{i}.0/24", AvailabilityZone=f"eu-west-3{z}")["Subnet"]["SubnetId"] for i, z in enumerate("ab")]
def sg(n): return ec2.create_security_group(GroupName=n, Description=n, VpcId=vpc)["GroupId"]
for s in subs: ec2.modify_subnet_attribute(SubnetId=s, MapPublicIpOnLaunch={"Value": True})
web, app, db = sg("web"), sg("app"), sg("db")
ec2.authorize_security_group_ingress(GroupId=app, IpPermissions=[{"IpProtocol": "tcp", "FromPort": 22, "ToPort": 22, "IpRanges": [{"CidrIp": "0.0.0.0/0"}]}])
ec2.authorize_security_group_ingress(GroupId=db, IpPermissions=[{"IpProtocol": "tcp", "FromPort": 5432, "ToPort": 5432, "UserIdGroupPairs": [{"GroupId": app}]}])
ami = ec2.describe_images()["Images"][0]["ImageId"]
ids = [ec2.run_instances(ImageId=ami, MinCount=1, MaxCount=1, InstanceType="t3.small", UserData="SECRET-USERDATA", TagSpecifications=name(n, "instance"), SubnetId=subs[0], SecurityGroupIds=[app])["Instances"][0]["InstanceId"] for n in ["boutique-1", "boutique-2"]]
ec2.create_volume(AvailabilityZone="eu-west-3a", Size=100, TagSpecifications=name("ancien-disque", "volume")); ec2.allocate_address(Domain="vpc")
lb = c("elbv2"); b = lb.create_load_balancer(Name="entree", Subnets=subs, SecurityGroups=[web])["LoadBalancers"][0]
tg = lb.create_target_group(Name="boutique", Protocol="HTTP", Port=80, VpcId=vpc)["TargetGroups"][0]["TargetGroupArn"]
lb.register_targets(TargetGroupArn=tg, Targets=[{"Id": i} for i in ids]); lb.create_listener(LoadBalancerArn=b["LoadBalancerArn"], Protocol="HTTP", Port=80, DefaultActions=[{"Type": "forward", "TargetGroupArn": tg}])
rds = c("rds"); rds.create_db_subnet_group(DBSubnetGroupName="g", DBSubnetGroupDescription="g", SubnetIds=subs)
rds.create_db_instance(DBInstanceIdentifier="commandes", Engine="postgres", DBInstanceClass="db.t3.small", AllocatedStorage=50, MasterUsername="u", MasterUserPassword="SECRET-PASSWORD", DBSubnetGroupName="g", VpcSecurityGroupIds=[db], BackupRetentionPeriod=0)
c("s3", "us-east-1").create_bucket(Bucket="boutique-images", CreateBucketConfiguration={"LocationConstraint": "eu-west-3"})
c("sqs", "us-east-1").create_queue(QueueName="factures"); c("dynamodb", "us-east-1").create_table(TableName="paniers", KeySchema=[{"AttributeName": "id", "KeyType": "HASH"}], AttributeDefinitions=[{"AttributeName": "id", "AttributeType": "S"}], BillingMode="PAY_PER_REQUEST")
r53 = c("route53"); z = r53.create_hosted_zone(Name="exemple.fr", CallerReference="1")["HostedZone"]["Id"]
r53.change_resource_record_sets(HostedZoneId=z, ChangeBatch={"Changes": [{"Action": "CREATE", "ResourceRecordSet": {"Name": "old.exemple.fr", "Type": "CNAME", "TTL": 60, "ResourceRecords": [{"Value": b["DNSName"]}]}}, {"Action": "CREATE", "ResourceRecordSet": {"Name": "exemple.fr", "Type": "TXT", "TTL": 60, "ResourceRecords": [{"Value": '"SECRET-TXT"'}]}}]})
import io, zipfile
z = io.BytesIO(); f = zipfile.ZipFile(z, "w"); f.writestr("index.mjs", "export const handler = async () => ({ statusCode: 200 })"); f.close()
role = c("iam").create_role(RoleName="hello", AssumeRolePolicyDocument="{}")["Role"]["Arn"]
fn = c("lambda").create_function(FunctionName="hello-world", Runtime="nodejs22.x", Handler="index.handler", Role=role, Code={"ZipFile": z.getvalue()}, Environment={"Variables": {"KEY": "SECRET-VARIABLE"}})["FunctionArn"]
g = c("apigatewayv2"); api = g.create_api(Name="hello-world", ProtocolType="HTTP")["ApiId"]
to = g.create_integration(ApiId=api, IntegrationType="AWS_PROXY", IntegrationUri=fn, PayloadFormatVersion="2.0")["IntegrationId"]
g.create_route(ApiId=api, RouteKey="ANY /hello-world", Target=f"integrations/{to}"); g.create_stage(ApiId=api, StageName="$default", AutoDeploy=True)
print(b["DNSName"])
